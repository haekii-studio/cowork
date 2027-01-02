import { execFile } from "node:child_process";
import dns from "node:dns/promises";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { Injectable } from "@nestjs/common";
import { getEnv } from "../../../shared/config/env";
import {
  assertPublicHttpTarget,
  parseAndValidatePublicUrl,
  SsrfGuardError,
} from "../../../shared/security/ssrf-guard";
import type { GitAuthMethod, GitProvider } from "../domain/git-connection/git-connection";
import type {
  BrowseRemoteReposResult,
  DiscoveredAppAsset,
  DiscoveredGuideAsset,
  DiscoveredLogoFile,
  DiscoveredManifestFile,
  DiscoveredOntologyFile,
  DiscoveredSkillAsset,
  FetchedGitRepoAssets,
  GitConnectionAuthParams,
  GitHostClientPort,
  GitVerifyResult,
  RemoteGitRepositoryItem,
  RemoteHeadCheckResult,
  ScannedRepoCandidate,
} from "../domain/git-connection/git-host.client.port";
import type { DetectedManifestEntry } from "../domain/git-connection/plugin-diagnostic";

@Injectable()
export class GitHostClientImpl implements GitHostClientPort {
  private static readonly execFileAsync = promisify(execFile);
  private static readonly REQUEST_TIMEOUT_MS = 12_000;
  private static readonly CLONE_TIMEOUT_MS = 60_000;
  private static readonly MAX_SKILL_FILE_BYTES = 10 * 1024 * 1024;
  private static readonly MAX_LOGO_BYTES = 4 * 1024 * 1024;
  private static readonly LOGO_MIME_BY_EXT: Readonly<Record<string, string>> = {
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
  };
  private static readonly AUTO_LOGO_FILES = [
    "logo.png",
    "logo.svg",
    "logo.webp",
    "logo.jpg",
    "logo.jpeg",
    "logo.gif",
  ] as const;
  private static readonly ALWAYS_BLOCKED_METADATA_HOSTS = new Set([
    "169.254.169.254",
    "metadata.google.internal",
    "metadata",
  ]);

  async verifyConnection(params: GitConnectionAuthParams): Promise<GitVerifyResult> {
    const endpoint = GitHostClientImpl.buildVerifyEndpoint(params);
    const guarded = await GitHostClientImpl.requestJson(endpoint, params);

    if (!guarded.ok) {
      return {
        ok: false,
        account: null,
        apiHint: null,
        errorCode: guarded.errorCode,
        errorMessage: guarded.errorMessage,
      };
    }

    const payload = guarded.data;
    const account = GitHostClientImpl.extractAccountName(params.provider, params.authMethod, payload);
    return {
      ok: true,
      account,
      apiHint: `${params.provider.toUpperCase()} (${params.baseUrl})`,
    };
  }

  async listRepositories(
    params: GitConnectionAuthParams & { query?: string; page?: number; perPage?: number },
  ): Promise<BrowseRemoteReposResult> {
    const page = Math.max(1, params.page ?? 1);
    const perPage = Math.min(Math.max(1, params.perPage ?? 30), 50);
    const q = (params.query ?? "").trim();
    const endpoint = GitHostClientImpl.buildListReposEndpoint(params, { q, page, perPage });

    const guarded = await GitHostClientImpl.requestJson(endpoint, params);
    if (!guarded.ok) {
      throw new Error(guarded.errorMessage ?? "원격 저장소 목록 조회에 실패했습니다.");
    }

    const rawItems = GitHostClientImpl.extractRepoList(params.provider, params.authMethod, guarded.data);
    const normalized = rawItems
      .map((raw) => GitHostClientImpl.normalizeRemoteRepo(params.provider, raw))
      .filter((item): item is RemoteGitRepositoryItem => item !== null);

    // GitHub PAT /user/repos API는 q 파라미터를 지원하지 않으므로 서버 측에서 이름·설명으로 보조 필터링한다.
    const filtered =
      params.provider === "github" && q
        ? normalized.filter(
            (repo) =>
              repo.repoFullName.toLowerCase().includes(q.toLowerCase()) ||
              (repo.description ?? "").toLowerCase().includes(q.toLowerCase()),
          )
        : normalized;

    return {
      items: filtered,
      hasMore: rawItems.length >= perPage,
    };
  }

  /**
   * 연결된 호스팅의 저장소 목록을 순회하며 표준 규격 파일(.claude-plugin/*, marketplace.json,
   * fellow-plugin.json, fellow-app.json, cowork-app.json, coop-app.json, .mcp.json, .agents/skills/*, skills/*)이
   * 하나라도 감지된 저장소만 후보로 반환합니다.
   */
  async scanRepositoryCandidates(
    params: GitConnectionAuthParams & { maxRepos?: number },
  ): Promise<{ scannedCount: number; candidates: ScannedRepoCandidate[] }> {
    const maxRepos = Math.min(Math.max(1, params.maxRepos ?? 60), 120);
    const collected: RemoteGitRepositoryItem[] = [];
    let page = 1;

    while (collected.length < maxRepos) {
      const batch = await this.listRepositories({
        ...params,
        page,
        perPage: Math.min(50, maxRepos - collected.length),
      });
      if (batch.items.length === 0) break;
      collected.push(...batch.items);
      if (!batch.hasMore) break;
      page++;
    }

    const candidates: ScannedRepoCandidate[] = [];
    const seen = new Set<string>();
    const limited = collected.slice(0, maxRepos);

    for (const repo of limited) {
      const key = repo.repoFullName.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      const detectedManifests = await GitHostClientImpl.detectManifestsViaApi(params, repo);
      if (detectedManifests.length > 0) {
        candidates.push({ repo, detectedManifests });
      }
    }

    return { scannedCount: limited.length, candidates };
  }

  async checkLatestCommit(
    params: GitConnectionAuthParams & {
      repoFullName: string;
      branch: string;
      lastEtag: string | null;
    },
  ): Promise<RemoteHeadCheckResult> {
    const endpoint = GitHostClientImpl.buildCommitHeadEndpoint(
      params.provider,
      params.baseUrl,
      params.repoFullName,
      params.branch,
    );
    const targetUrl = await GitHostClientImpl.validateTargetUrl(
      endpoint,
      params.allowPrivateNetwork,
    );

    const headers = GitHostClientImpl.buildHeaders(params.provider, params.token);
    if (params.lastEtag) {
      headers["If-None-Match"] = params.lastEtag;
    }

    // 리다이렉트 시 인증 토큰 유출을 막기 위해 항상 redirect: "manual"로 호출한다.
    const res = await fetch(targetUrl.toString(), {
      method: "GET",
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(GitHostClientImpl.REQUEST_TIMEOUT_MS),
    });

    if (res.status === 304) {
      return { unchanged: true, commitSha: null, etag: params.lastEtag };
    }
    if (res.status >= 300 && res.status < 400) {
      throw new Error(
        `HEAD 확인 중 리다이렉트(${res.status})가 감지되어 중단했습니다. 저장소 이름 변경 등으로 리다이렉트가 감지되었으니 연결된 저장소 주소를 확인해 주세요.`,
      );
    }
    if (!res.ok) {
      throw new Error(`원격 커밋 확인 실패 (HTTP ${res.status})`);
    }

    const etag = res.headers.get("etag");
    const json = (await res.json()) as Record<string, unknown>;
    const sha = GitHostClientImpl.extractCommitSha(params.provider, json);
    return { unchanged: false, commitSha: sha, etag };
  }

  async fetchRepositoryAssets(
    params: GitConnectionAuthParams & {
      repoFullName: string;
      cloneUrl: string;
      branch: string;
    },
  ): Promise<FetchedGitRepoAssets> {
    const cloneParsed = await GitHostClientImpl.validateTargetUrl(
      params.cloneUrl,
      params.allowPrivateNetwork,
    );
    const baseParsed = new URL(params.baseUrl);
    const expectedCloneOrigin =
      params.provider === "github" && baseParsed.hostname.toLowerCase() === "api.github.com"
        ? "https://github.com"
        : baseParsed.origin;
    if (cloneParsed.origin !== expectedCloneOrigin) {
      throw new SsrfGuardError(
        "blocked",
        `저장소 클론 URL 출처(${cloneParsed.origin})가 연결된 Git 서버 출처(${expectedCloneOrigin})와 일치하지 않습니다.`,
      );
    }

    const branch = params.branch.trim();
    if (!branch || branch.startsWith("-")) {
      throw new Error("유효하지 않은 Git 브랜치 이름입니다.");
    }

    const workdirRoot = path.resolve(getEnv().FELLOW_SYNC_WORKDIR);
    fs.mkdirSync(workdirRoot, { recursive: true });
    const safeSlug = params.repoFullName.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 48);
    const targetDir = path.join(
      workdirRoot,
      `git-${safeSlug}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    );

    // 토큰을 CLI 인자나 URL에 노출하지 않고 GIT_CONFIG_* 환경변수로 http.extraHeader를 전달합니다.
    const authHeader = GitHostClientImpl.buildGitCloneAuthHeader(params.provider, params.token);
    const cloneArgs = [
      "clone",
      "--depth",
      "1",
      "--branch",
      branch,
      "--single-branch",
      "--",
      cloneParsed.toString(),
      targetDir,
    ];

    try {
      await GitHostClientImpl.execFileAsync("git", cloneArgs, {
        timeout: GitHostClientImpl.CLONE_TIMEOUT_MS,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: "0",
          GIT_CONFIG_COUNT: "1",
          GIT_CONFIG_KEY_0: "http.extraHeader",
          GIT_CONFIG_VALUE_0: authHeader,
        },
      });

      const { stdout: shaOut } = await GitHostClientImpl.execFileAsync(
        "git",
        ["rev-parse", "HEAD"],
        { cwd: targetDir, timeout: 10_000 },
      );
      const commitSha = shaOut.trim();
      return GitHostClientImpl.collectRepoAssetsFromDir(targetDir, commitSha);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      const redacted = params.token ? rawMsg.split(params.token).join("***") : rawMsg;
      // 보안 가드: 원본 예외 객체에 Git 인증 토큰이 남을 수 있으므로 마스킹된 메시지만 새로 던진다.
      // eslint-disable-next-line preserve-caught-error
      throw new Error(`저장소(${params.repoFullName}) 동기화 클론 실패: ${redacted}`);
    } finally {
      fs.rmSync(targetDir, { recursive: true, force: true });
    }
  }

  /**
   * 공개 Git 저장소를 SSRF 가드 통과 후 인증 헤더(토큰) 없이 얕은 클론해 표준 규격 자산을 추출합니다.
   */
  async fetchPublicRepositoryAssets(params: {
    repoUrl: string;
    branch?: string;
  }): Promise<FetchedGitRepoAssets> {
    const safeUrl = parseAndValidatePublicUrl(params.repoUrl);
    await assertPublicHttpTarget(safeUrl);

    const branch = params.branch?.trim() || "";
    if (branch.startsWith("-")) {
      throw new Error("유효하지 않은 Git 브랜치 이름입니다.");
    }

    const workdirRoot = path.resolve(getEnv().FELLOW_SYNC_WORKDIR);
    fs.mkdirSync(workdirRoot, { recursive: true });
    const safeSlug = safeUrl.pathname.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 48) || "public";
    const targetDir = path.join(
      workdirRoot,
      `pub-${safeSlug}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    );

    const cloneArgs = branch
      ? ["clone", "--depth", "1", "--branch", branch, "--single-branch", "--", safeUrl.toString(), targetDir]
      : ["clone", "--depth", "1", "--single-branch", "--", safeUrl.toString(), targetDir];

    try {
      await GitHostClientImpl.execFileAsync("git", cloneArgs, {
        timeout: GitHostClientImpl.CLONE_TIMEOUT_MS,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: "0",
        },
      });

      const { stdout: shaOut } = await GitHostClientImpl.execFileAsync(
        "git",
        ["rev-parse", "HEAD"],
        { cwd: targetDir, timeout: 10_000 },
      );
      return GitHostClientImpl.collectRepoAssetsFromDir(targetDir, shaOut.trim());
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // eslint-disable-next-line preserve-caught-error
      throw new Error(`공개 저장소(${safeUrl.origin}${safeUrl.pathname}) 클론 실패: ${msg}`);
    } finally {
      fs.rmSync(targetDir, { recursive: true, force: true });
    }
  }

  private static async validateTargetUrl(
    rawUrl: string,
    allowPrivateNetwork: boolean,
  ): Promise<URL> {
    if (!allowPrivateNetwork) {
      const parsed = parseAndValidatePublicUrl(rawUrl);
      await assertPublicHttpTarget(parsed);
      return parsed;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl.trim());
    } catch {
      throw new SsrfGuardError("blocked", "유효한 HTTP(S) URL 형식이 아닙니다.");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new SsrfGuardError("blocked", "HTTP 또는 HTTPS 프로토콜만 허용됩니다.");
    }
    if (parsed.username || parsed.password) {
      throw new SsrfGuardError("blocked", "인증 정보가 포함된 URL은 허용되지 않습니다.");
    }
    const rawHost = parsed.hostname.toLowerCase();
    const host = rawHost.startsWith("[") && rawHost.endsWith("]") ? rawHost.slice(1, -1) : rawHost;
    // 사내망 셀프호스트를 허용하더라도 클라우드 메타데이터 호스트와 169.254.0.0/16 대역은 항상 차단한다.
    if (GitHostClientImpl.ALWAYS_BLOCKED_METADATA_HOSTS.has(host)) {
      throw new SsrfGuardError("blocked", "클라우드 메타데이터 호스트는 허용되지 않습니다.");
    }
    if (net.isIP(host) !== 0) {
      if (GitHostClientImpl.isMetadataIp(host)) {
        throw new SsrfGuardError("blocked", "클라우드 메타데이터 IP 대역은 허용되지 않습니다.");
      }
      return parsed;
    }

    let records: Array<{ address: string; family: number }>;
    try {
      records = await dns.lookup(host, { all: true, verbatim: true });
    } catch {
      throw new SsrfGuardError("dns_failed", "대상 호스트의 DNS 주소를 확인할 수 없습니다.");
    }
    if (records.length === 0) {
      throw new SsrfGuardError("blocked", "대상 호스트의 주소를 확인할 수 없습니다.");
    }
    for (const record of records) {
      if (GitHostClientImpl.isMetadataIp(record.address)) {
        throw new SsrfGuardError("blocked", "클라우드 메타데이터 IP 대역은 허용되지 않습니다.");
      }
    }
    return parsed;
  }

  private static isMetadataIp(rawIp: string): boolean {
    const stripped = rawIp.trim().toLowerCase();
    const ip = stripped.includes("%") ? stripped.slice(0, stripped.indexOf("%")) : stripped;
    if (net.isIP(ip) === 4) {
      const [a, b] = ip.split(".").map(Number);
      return a === 169 && b === 254;
    }
    const mappedDotted = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i.exec(ip);
    if (mappedDotted?.[1]) {
      const [a, b] = mappedDotted[1].split(".").map(Number);
      return a === 169 && b === 254;
    }
    const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
    if (mappedHex?.[1]) {
      return parseInt(mappedHex[1], 16) === 0xa9fe;
    }
    const fullMapped = /^(?:0+:){5}ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
    if (fullMapped?.[1]) {
      return parseInt(fullMapped[1], 16) === 0xa9fe;
    }
    return false;
  }

  private static async requestJson(
    endpoint: string,
    params: GitConnectionAuthParams,
  ): Promise<{
    ok: boolean;
    data: unknown;
    errorCode?: GitVerifyResult["errorCode"];
    errorMessage?: string;
  }> {
    let targetUrl: URL;
    try {
      targetUrl = await GitHostClientImpl.validateTargetUrl(endpoint, params.allowPrivateNetwork);
    } catch (err) {
      return {
        ok: false,
        data: null,
        errorCode: "SSRF_BLOCKED",
        errorMessage:
          err instanceof Error
            ? `${err.message} (사내망 Git 서버라면 '사내 사설망 호스트 허용' 옵션을 켜세요.)`
            : "안전하지 않은 호스트 주소가 차단되었습니다.",
      };
    }

    let res: Response;
    try {
      res = await fetch(targetUrl.toString(), {
        method: "GET",
        headers: GitHostClientImpl.buildHeaders(params.provider, params.token),
        redirect: "manual",
        signal: AbortSignal.timeout(GitHostClientImpl.REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "네트워크 연결 오류";
      return {
        ok: false,
        data: null,
        errorCode: "NETWORK_ERROR",
        errorMessage: `Git 서버에 연결할 수 없습니다: ${message}`,
      };
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location") ?? "(알 수 없음)";
      return {
        ok: false,
        data: null,
        errorCode: "REDIRECT_DETECTED",
        errorMessage: `요청이 리다이렉트되었습니다 (HTTP ${res.status} → ${location}). 인증 헤더 보호를 위해 최종 HTTPS URL을 직접 입력해 주세요.`,
      };
    }

    if (res.status === 401) {
      return {
        ok: false,
        data: null,
        errorCode: "UNAUTHORIZED",
        errorMessage: "인증 토큰이 유효하지 않거나 만료되었습니다 (HTTP 401).",
      };
    }

    if (res.status === 403) {
      return {
        ok: false,
        data: null,
        errorCode: "FORBIDDEN",
        errorMessage: "토큰 권한(스코프)이 부족하거나 API 호출 한도에 도달했습니다 (HTTP 403).",
      };
    }

    if (res.status === 404) {
      return {
        ok: false,
        data: null,
        errorCode: "NOT_FOUND",
        errorMessage:
          "API 경로를 찾을 수 없습니다 (HTTP 404). 호스팅 종류(GitHub/GitLab/Gitea)와 Base URL을 확인해 주세요.",
      };
    }

    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    const rawText = await res.text();
    if (contentType.includes("text/html") || /^\s*<!doctype\s+html|^\s*<html/i.test(rawText)) {
      return {
        ok: false,
        data: null,
        errorCode: "NON_JSON_RESPONSE",
        errorMessage:
          "API JSON 대신 웹 페이지(HTML)가 반환되었습니다. 호스트 주소와 API 엔드포인트를 확인해 주세요.",
      };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return {
        ok: false,
        data: null,
        errorCode: "NON_JSON_RESPONSE",
        errorMessage: `올바른 JSON 응답이 아닙니다 (HTTP ${res.status}). Base URL을 확인해 주세요.`,
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        data: parsed,
        errorCode: "NETWORK_ERROR",
        errorMessage: `Git API 오류 (HTTP ${res.status})`,
      };
    }

    return { ok: true, data: parsed };
  }

  private static buildHeaders(provider: GitProvider, token: string): Record<string, string> {
    const base: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": "Fellow-Git-Sync/1.0",
    };
    if (provider === "github") {
      base.Accept = "application/vnd.github+json";
      base["X-GitHub-Api-Version"] = "2022-11-28";
      base.Authorization = `Bearer ${token}`;
      return base;
    }
    if (provider === "gitlab") {
      base["PRIVATE-TOKEN"] = token;
      return base;
    }
    base.Authorization = `token ${token}`;
    return base;
  }

  private static buildGitCloneAuthHeader(provider: GitProvider, token: string): string {
    if (provider === "gitlab") {
      const encoded = Buffer.from(`oauth2:${token}`, "utf8").toString("base64");
      return `Authorization: Basic ${encoded}`;
    }
    const encoded = Buffer.from(`x-access-token:${token}`, "utf8").toString("base64");
    return `Authorization: Basic ${encoded}`;
  }

  private static buildVerifyEndpoint(params: GitConnectionAuthParams): string {
    if (params.provider === "github") {
      if (params.authMethod === "github_app") {
        return `${params.baseUrl}/installation/repositories?per_page=1`;
      }
      return `${params.baseUrl}/user`;
    }
    if (params.provider === "gitlab") {
      return `${params.baseUrl}/api/v4/user`;
    }
    return `${params.baseUrl}/api/v1/user`;
  }

  private static buildListReposEndpoint(
    params: GitConnectionAuthParams,
    opts: { q: string; page: number; perPage: number },
  ): string {
    if (params.provider === "github") {
      if (params.authMethod === "github_app") {
        return `${params.baseUrl}/installation/repositories?per_page=${opts.perPage}&page=${opts.page}`;
      }
      return `${params.baseUrl}/user/repos?affiliation=owner,collaborator,organization_member&sort=updated&per_page=${opts.perPage}&page=${opts.page}`;
    }
    if (params.provider === "gitlab") {
      const qs = new URLSearchParams({
        membership: "true",
        simple: "true",
        order_by: "last_activity_at",
        per_page: String(opts.perPage),
        page: String(opts.page),
      });
      if (opts.q) qs.set("search", opts.q);
      return `${params.baseUrl}/api/v4/projects?${qs.toString()}`;
    }
    const qs = new URLSearchParams({
      limit: String(opts.perPage),
      page: String(opts.page),
      sort: "updated",
    });
    if (opts.q) qs.set("q", opts.q);
    return `${params.baseUrl}/api/v1/repos/search?${qs.toString()}`;
  }

  private static buildCommitHeadEndpoint(
    provider: GitProvider,
    baseUrl: string,
    repoFullName: string,
    branch: string,
  ): string {
    if (provider === "github") {
      return `${baseUrl}/repos/${repoFullName}/commits/${encodeURIComponent(branch)}`;
    }
    if (provider === "gitlab") {
      return `${baseUrl}/api/v4/projects/${encodeURIComponent(repoFullName)}/repository/branches/${encodeURIComponent(branch)}`;
    }
    return `${baseUrl}/api/v1/repos/${repoFullName}/branches/${encodeURIComponent(branch)}`;
  }

  private static extractAccountName(
    provider: GitProvider,
    authMethod: GitAuthMethod,
    payload: unknown,
  ): string | null {
    if (!payload || typeof payload !== "object") return null;
    const obj = payload as Record<string, unknown>;
    if (provider === "github" && authMethod === "github_app") {
      const total = typeof obj.total_count === "number" ? obj.total_count : null;
      return total !== null ? `GitHub App (${total}개 저장소 접근 가능)` : "GitHub App";
    }
    const login =
      typeof obj.login === "string"
        ? obj.login
        : typeof obj.username === "string"
          ? obj.username
          : typeof obj.name === "string"
            ? obj.name
            : null;
    return login ? `@${login}` : null;
  }

  private static extractRepoList(
    provider: GitProvider,
    authMethod: GitAuthMethod,
    payload: unknown,
  ): Array<Record<string, unknown>> {
    if (Array.isArray(payload)) {
      return payload.filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"));
    }
    if (payload && typeof payload === "object") {
      const obj = payload as Record<string, unknown>;
      if (provider === "github" && authMethod === "github_app" && Array.isArray(obj.repositories)) {
        return obj.repositories as Array<Record<string, unknown>>;
      }
      if (provider === "gitea" && Array.isArray(obj.data)) {
        return obj.data as Array<Record<string, unknown>>;
      }
    }
    return [];
  }

  private static normalizeRemoteRepo(
    provider: GitProvider,
    raw: Record<string, unknown>,
  ): RemoteGitRepositoryItem | null {
    if (provider === "gitlab") {
      const fullName =
        typeof raw.path_with_namespace === "string" ? raw.path_with_namespace : "";
      const cloneUrl = typeof raw.http_url_to_repo === "string" ? raw.http_url_to_repo : "";
      const webUrl = typeof raw.web_url === "string" ? raw.web_url : "";
      if (!fullName || !cloneUrl) return null;
      return {
        repoFullName: fullName,
        cloneUrl,
        webUrl: webUrl || cloneUrl.replace(/\.git$/i, ""),
        defaultBranch:
          typeof raw.default_branch === "string" && raw.default_branch
            ? raw.default_branch
            : "main",
        isPrivate: raw.visibility !== "public",
        description: typeof raw.description === "string" ? raw.description : null,
        updatedAt: typeof raw.last_activity_at === "string" ? raw.last_activity_at : null,
      };
    }

    const fullName = typeof raw.full_name === "string" ? raw.full_name : "";
    const cloneUrl = typeof raw.clone_url === "string" ? raw.clone_url : "";
    const webUrl = typeof raw.html_url === "string" ? raw.html_url : "";
    if (!fullName || !cloneUrl) return null;
    return {
      repoFullName: fullName,
      cloneUrl,
      webUrl: webUrl || cloneUrl.replace(/\.git$/i, ""),
      defaultBranch:
        typeof raw.default_branch === "string" && raw.default_branch
          ? raw.default_branch
          : "main",
      isPrivate: Boolean(raw.private),
      description: typeof raw.description === "string" ? raw.description : null,
      updatedAt:
        typeof raw.updated_at === "string"
          ? raw.updated_at
          : typeof raw.pushed_at === "string"
            ? raw.pushed_at
            : null,
    };
  }

  private static extractCommitSha(
    provider: GitProvider,
    payload: Record<string, unknown>,
  ): string | null {
    if (provider === "github") {
      return typeof payload.sha === "string" ? payload.sha : null;
    }
    const commit = payload.commit as Record<string, unknown> | undefined;
    if (typeof commit?.id === "string") return commit.id;
    if (typeof commit?.sha === "string") return commit.sha;
    return null;
  }

  private static async detectManifestsViaApi(
    params: GitConnectionAuthParams,
    repo: RemoteGitRepositoryItem,
  ): Promise<DetectedManifestEntry[]> {
    const branch = encodeURIComponent(repo.defaultBranch || "main");
    let treePaths: string[] = [];

    try {
      if (params.provider === "github") {
        const res = await GitHostClientImpl.requestJson(
          `${params.baseUrl}/repos/${repo.repoFullName}/git/trees/${branch}?recursive=1`,
          params,
        );
        if (res.ok && res.data && typeof res.data === "object") {
          const tree = (res.data as Record<string, unknown>).tree;
          if (Array.isArray(tree)) {
            treePaths = tree
              .map((entry) =>
                entry && typeof entry === "object"
                  ? String((entry as Record<string, unknown>).path ?? "")
                  : "",
              )
              .filter(Boolean);
          }
        }
      } else if (params.provider === "gitlab") {
        const res = await GitHostClientImpl.requestJson(
          `${params.baseUrl}/api/v4/projects/${encodeURIComponent(repo.repoFullName)}/repository/tree?ref=${branch}&recursive=true&per_page=100`,
          params,
        );
        if (res.ok && Array.isArray(res.data)) {
          treePaths = res.data
            .map((entry) =>
              entry && typeof entry === "object"
                ? String((entry as Record<string, unknown>).path ?? "")
                : "",
            )
            .filter(Boolean);
        }
      } else {
        const res = await GitHostClientImpl.requestJson(
          `${params.baseUrl}/api/v1/repos/${repo.repoFullName}/git/trees/${branch}?recursive=1`,
          params,
        );
        if (res.ok && res.data && typeof res.data === "object") {
          const tree = (res.data as Record<string, unknown>).tree;
          if (Array.isArray(tree)) {
            treePaths = tree
              .map((entry) =>
                entry && typeof entry === "object"
                  ? String((entry as Record<string, unknown>).path ?? "")
                  : "",
              )
              .filter(Boolean);
          }
        }
      }
    } catch {
      // 개별 저장소 트리 조회 실패(빈 저장소 등)가 전체 스캔을 중단시키지 않도록 무시합니다.
      return [];
    }

    return GitHostClientImpl.classifyManifestPaths(treePaths);
  }

  private static classifyManifestPaths(paths: ReadonlyArray<string>): DetectedManifestEntry[] {
    const found: DetectedManifestEntry[] = [];
    const seen = new Set<string>();
    const add = (kind: DetectedManifestEntry["kind"], relPath: string) => {
      const key = `${kind}:${relPath}`;
      if (seen.has(key)) return;
      seen.add(key);
      found.push({ kind, path: relPath });
    };

    for (const raw of paths) {
      const p = raw.replace(/\\/g, "/").replace(/^\.\//, "");
      if (p.includes("node_modules/") || p.startsWith(".git/")) continue;
      if (p === ".fellow-plugin/marketplace.json" || p === ".cowork-plugin/marketplace.json") {
        add("marketplace", p);
      } else if (
        p === ".fellow-plugin/plugin.json" ||
        p.endsWith("/.fellow-plugin/plugin.json") ||
        p === ".cowork-plugin/plugin.json" ||
        p.endsWith("/.cowork-plugin/plugin.json")
      ) {
        add("plugin", p);
      }
    }

    return found.slice(0, 60);
  }

  private static collectRepoAssetsFromDir(
    repoRoot: string,
    commitSha: string,
  ): FetchedGitRepoAssets {
    const allRelFiles = GitHostClientImpl.listFilesRecursive(repoRoot);
    const detectedManifests = GitHostClientImpl.classifyManifestPaths(allRelFiles);

    const readIfExists = (relPath: string): DiscoveredManifestFile | null => {
      const full = path.join(repoRoot, relPath);
      if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return null;
      const stat = fs.statSync(full);
      if (stat.size > 2 * 1024 * 1024) return null;
      return { path: relPath, content: fs.readFileSync(full, "utf8") };
    };

    const marketplaceJson =
      readIfExists(".fellow-plugin/marketplace.json") ??
      readIfExists(".cowork-plugin/marketplace.json");
    const pluginJsonFiles: DiscoveredManifestFile[] = [];
    const mcpJsonFiles: DiscoveredManifestFile[] = [];
    const logoFiles: DiscoveredLogoFile[] = [];
    const seenLogoPaths = new Set<string>();
    const repoRealRoot = fs.realpathSync(repoRoot);
    const repoRealPrefix = repoRealRoot.endsWith(path.sep)
      ? repoRealRoot
      : `${repoRealRoot}${path.sep}`;

    const collectLogoIfSafe = (relPath: string) => {
      const normalized = relPath.replace(/\\/g, "/").replace(/^\.\//, "");
      if (
        !normalized ||
        seenLogoPaths.has(normalized) ||
        normalized.startsWith("/") ||
        normalized.includes("\0")
      ) {
        return;
      }
      const ext = path.extname(normalized).toLowerCase();
      const mimeType = GitHostClientImpl.LOGO_MIME_BY_EXT[ext];
      if (!mimeType) return;

      const candidate = path.resolve(repoRoot, normalized);
      if (!candidate.startsWith(`${path.resolve(repoRoot)}${path.sep}`)) return;
      if (!fs.existsSync(candidate)) return;

      // 심볼릭 링크를 통한 저장소 외부 파일 읽기를 차단합니다.
      let realTarget: string;
      try {
        realTarget = fs.realpathSync(candidate);
      } catch {
        return;
      }
      if (!realTarget.startsWith(repoRealPrefix)) return;

      const stat = fs.statSync(realTarget);
      if (!stat.isFile() || stat.size === 0 || stat.size > GitHostClientImpl.MAX_LOGO_BYTES) {
        return;
      }
      seenLogoPaths.add(normalized);
      logoFiles.push({
        path: normalized,
        buffer: fs.readFileSync(realTarget),
        mimeType,
      });
    };

    for (const rel of allRelFiles) {
      const pluginManifestSuffix = rel === ".fellow-plugin/plugin.json" || rel.endsWith("/.fellow-plugin/plugin.json")
        ? ".fellow-plugin"
        : rel === ".cowork-plugin/plugin.json" || rel.endsWith("/.cowork-plugin/plugin.json")
          ? ".cowork-plugin"
          : null;
      if (pluginManifestSuffix) {
        const entry = readIfExists(rel);
        if (entry) {
          pluginJsonFiles.push(entry);
          const pluginFileRel = `${pluginManifestSuffix}/plugin.json`;
          const pluginBaseDir =
            rel === pluginFileRel ? "." : rel.slice(0, -(`/${pluginFileRel}`.length));
          const autoPrefix =
            pluginBaseDir === "."
              ? pluginManifestSuffix
              : `${pluginBaseDir}/${pluginManifestSuffix}`;
          for (const autoName of GitHostClientImpl.AUTO_LOGO_FILES) {
            collectLogoIfSafe(`${autoPrefix}/${autoName}`);
          }
          try {
            const parsed = JSON.parse(entry.content) as Record<string, unknown>;
            const rawLogo =
              typeof parsed.logo === "string"
                ? parsed.logo.trim()
                : typeof parsed.icon === "string"
                  ? parsed.icon.trim()
                  : typeof parsed.iconUrl === "string"
                    ? parsed.iconUrl.trim()
                    : "";
            if (rawLogo && !/^https?:\/\//i.test(rawLogo)) {
              const joined =
                pluginBaseDir === "."
                  ? rawLogo
                  : path.posix.normalize(path.posix.join(pluginBaseDir, rawLogo));
              const normalizedJoined = path.posix.normalize(joined).replace(/^\.\//, "");
              if (!normalizedJoined.startsWith("../") && normalizedJoined !== "..") {
                collectLogoIfSafe(normalizedJoined);
              }
            }
          } catch {
            // 손상된 JSON은 도메인 파서가 진단 경고로 보고합니다.
          }
        }
      } else if (rel === ".mcp.json" || rel.endsWith("/.mcp.json")) {
        const entry = readIfExists(rel);
        if (entry) mcpJsonFiles.push(entry);
      }
    }

    const skills = GitHostClientImpl.discoverSkillsRecursive(repoRoot, allRelFiles);
    const guides = GitHostClientImpl.discoverGuides(repoRoot);
    const apps = GitHostClientImpl.discoverApps(repoRoot);
    const ontologyFiles = GitHostClientImpl.discoverOntologyFiles(repoRoot);

    return {
      commitSha,
      skills,
      guides,
      apps,
      ontologyFiles,
      marketplaceJson,
      pluginJsonFiles,
      mcpJsonFiles,
      logoFiles,
      detectedManifests,
    };
  }

  private static discoverSkillsRecursive(
    repoRoot: string,
    allRelFiles: ReadonlyArray<string>,
  ): DiscoveredSkillAsset[] {
    const found: DiscoveredSkillAsset[] = [];
    const seenSourcePaths = new Set<string>();

    for (const rel of allRelFiles) {
      const match = /^(.*?(?:\.agents\/skills|skills)\/([^/]+))\/SKILL\.md$/.exec(rel);
      if (!match || !match[1] || !match[2]) continue;
      if (seenSourcePaths.has(rel)) continue;
      seenSourcePaths.add(rel);

      const skillRelDir = match[1];
      const slug = match[2].trim().toLowerCase();
      const skillDir = path.join(repoRoot, skillRelDir);
      const skillMdPath = path.join(repoRoot, rel);
      if (!fs.existsSync(skillMdPath) || !fs.statSync(skillMdPath).isFile()) continue;

      const rawSkillMd = fs.readFileSync(skillMdPath, "utf8");
      const relFiles = GitHostClientImpl.listFilesRecursive(skillDir).filter(
        (f) => f !== "SKILL.md" && f !== ".source-meta.json",
      );

      const files: DiscoveredSkillAsset["files"] = [];
      for (const relPath of relFiles.slice(0, 200)) {
        const full = path.join(skillDir, relPath);
        const stat = fs.statSync(full);
        if (stat.size > GitHostClientImpl.MAX_SKILL_FILE_BYTES) continue;
        files.push({
          relPath,
          buffer: fs.readFileSync(full),
          executable: Boolean(stat.mode & 0o111),
        });
      }

      found.push({
        slug,
        sourcePath: rel,
        rawSkillMd,
        files,
      });
    }

    return found;
  }

  private static discoverGuides(repoRoot: string): DiscoveredGuideAsset[] {
    const roots = ["guides", "docs/guides"];
    const found: DiscoveredGuideAsset[] = [];
    const seenSlugs = new Set<string>();

    for (const relRoot of roots) {
      const baseDir = path.join(repoRoot, relRoot);
      if (!fs.existsSync(baseDir) || !fs.statSync(baseDir).isDirectory()) continue;

      for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".md")) continue;
        const slug = entry.name.replace(/\.md$/i, "").trim().toLowerCase();
        if (!slug || seenSlugs.has(slug)) continue;
        seenSlugs.add(slug);

        const full = path.join(baseDir, entry.name);
        found.push({
          slug,
          sourcePath: `${relRoot}/${entry.name}`,
          rawMarkdown: fs.readFileSync(full, "utf8"),
        });
      }
    }

    return found;
  }

  private static discoverApps(repoRoot: string): DiscoveredAppAsset[] {
    const found: DiscoveredAppAsset[] = [];
    const manifestCandidates = ["fellow-app.json", "cowork-app.json", "coop-app.json"] as const;

    for (const filename of manifestCandidates) {
      const rootManifest = path.join(repoRoot, filename);
      if (fs.existsSync(rootManifest) && fs.statSync(rootManifest).isFile()) {
        found.push({
          sourcePath: filename,
          rawJson: fs.readFileSync(rootManifest, "utf8"),
        });
        break;
      }
    }

    const appsDir = path.join(repoRoot, "apps");
    if (fs.existsSync(appsDir) && fs.statSync(appsDir).isDirectory()) {
      for (const entry of fs.readdirSync(appsDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        for (const filename of manifestCandidates) {
          const manifestPath = path.join(appsDir, entry.name, filename);
          if (fs.existsSync(manifestPath) && fs.statSync(manifestPath).isFile()) {
            found.push({
              sourcePath: `apps/${entry.name}/${filename}`,
              rawJson: fs.readFileSync(manifestPath, "utf8"),
            });
            break;
          }
        }
      }
    }

    return found;
  }

  private static discoverOntologyFiles(repoRoot: string): DiscoveredOntologyFile[] {
    const roots = ["ontology", "map"];
    const discovered: DiscoveredOntologyFile[] = [];
    const seen = new Set<string>();

    for (const relRoot of roots) {
      const targetDir = path.join(repoRoot, relRoot);
      if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
        continue;
      }

      const relFiles = GitHostClientImpl.listFilesRecursive(targetDir).filter((rel) =>
        /\.(yaml|yml)$/i.test(rel),
      );
      for (const rel of relFiles) {
        const filename = `${relRoot}/${rel}`;
        if (seen.has(filename)) continue;
        seen.add(filename);
        discovered.push({
          filename,
          content: fs.readFileSync(path.join(targetDir, rel), "utf8"),
        });
      }
    }

    return discovered;
  }

  private static listFilesRecursive(baseDir: string, currentDir = baseDir): string[] {
    const results: string[] = [];
    if (!fs.existsSync(currentDir)) return results;

    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const full = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        results.push(...GitHostClientImpl.listFilesRecursive(baseDir, full));
      } else if (entry.isFile()) {
        results.push(path.relative(baseDir, full).split(path.sep).join("/"));
      }
    }
    return results.sort();
  }
}
