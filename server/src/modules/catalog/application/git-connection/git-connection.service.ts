import crypto from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../../shared/error/error-code";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { decryptSecret, encryptSecret, maskSecretHint } from "../../../../shared/security/secret-box";
import { AUDIT_FACADE_TOKEN, type AuditFacade } from "../../../audit";
import type { AuthPrincipal } from "../../../identity";
import { ONTOLOGY_FACADE_TOKEN, type OntologyFacade } from "../../../ontology";
import { AppManifest } from "../../domain/app/app-manifest";
import { APP_REPOSITORY_TOKEN, type AppRepository } from "../../domain/app/app.repository";
import {
  detectAppSecurityEscalation,
  extractWebhookPushInfo,
  parseCoworkAppJson,
  verifyGitWebhookSignature,
} from "../../domain/git-connection/cowork-app-manifest.policy";
import { GitConnection } from "../../domain/git-connection/git-connection";
import {
  GitConnectionRepo,
  type GitRepoSyncSummary,
} from "../../domain/git-connection/git-connection-repo";
import {
  GIT_CONNECTION_REPOSITORY_TOKEN,
  type GitConnectionRepository,
} from "../../domain/git-connection/git-connection.repository";
import {
  GIT_HOST_CLIENT_TOKEN,
  type FetchedGitRepoAssets,
  type GitHostClientPort,
} from "../../domain/git-connection/git-host.client.port";
import { CatalogItem } from "../../domain/item/catalog-item";
import {
  CATALOG_ITEM_REPOSITORY_TOKEN,
  type CatalogItemRepository,
  type EntityRefInput,
  type SkillFileInput,
} from "../../domain/item/catalog-item.repository";
import {
  coerceAudience,
  coerceAutonomy,
  coerceRuntime,
  coerceTier,
  lintSkillContent,
  parseSkillMarkdown,
} from "../../domain/item/skill-governance.policy";
import {
  ARTIFACT_BLOB_STORAGE_TOKEN,
  type ArtifactBlobStoragePort,
} from "../../domain/storage/artifact-blob-storage.port";
import { prepareSkillFilePayloads } from "../../domain/storage/skill-file-payload.policy";
import { CatalogErrorCode } from "../catalog.error-code";
import type {
  AddGitRepoRequest,
  BrowseGitReposQuery,
  CreateGitConnectionRequest,
  UpdateGitConnectionRequest,
  UpdateGitRepoRequest,
  VerifyGitConnectionRequest,
} from "./git-connection.requests";
import type {
  BrowseGitReposView,
  CreatedGitConnectionView,
  GitConnectionRepoView,
  GitConnectionView,
  RotatedWebhookSecretView,
  SyncGitRepoResultView,
  VerifyGitConnectionResultView,
  WebhookHandleResultView,
} from "./git-connection.views";

@Injectable()
export class GitConnectionService {
  private static readonly ERROR_BACKOFF_MIN_SECONDS = 300;

  private readonly logger = new Logger(GitConnectionService.name);
  private readonly lastPolledAtMs = new Map<string, number>();
  private readonly failedStreakByRepo = new Map<string, number>();

  constructor(
    @Inject(GIT_CONNECTION_REPOSITORY_TOKEN)
    private readonly gitRepo: GitConnectionRepository,
    @Inject(CATALOG_ITEM_REPOSITORY_TOKEN)
    private readonly itemRepo: CatalogItemRepository,
    @Inject(APP_REPOSITORY_TOKEN)
    private readonly appRepo: AppRepository,
    @Inject(ARTIFACT_BLOB_STORAGE_TOKEN)
    private readonly blobStorage: ArtifactBlobStoragePort,
    @Inject(GIT_HOST_CLIENT_TOKEN)
    private readonly gitHost: GitHostClientPort,
    @Inject(ONTOLOGY_FACADE_TOKEN)
    private readonly ontologyFacade: OntologyFacade,
    @Inject(AUDIT_FACADE_TOKEN)
    private readonly auditFacade: AuditFacade,
    @Inject(TX_MANAGER_TOKEN)
    private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN)
    private readonly clock: Clock,
  ) {}

  async listConnections(): Promise<GitConnectionView[]> {
    return this.tx.inReadTx(async () => {
      const connections = await this.gitRepo.listAll();
      const views: GitConnectionView[] = [];
      for (const conn of connections) {
        const repos = await this.gitRepo.listReposByConnectionId(conn.id);
        views.push(GitConnectionService.toConnectionView(conn, repos));
      }
      return views;
    });
  }

  async verifyConnection(
    input: VerifyGitConnectionRequest,
  ): Promise<VerifyGitConnectionResultView> {
    const baseUrl = GitConnection.normalizeBaseUrl(input.provider, input.baseUrl);
    return this.gitHost.verifyConnection({
      provider: input.provider,
      authMethod: input.authMethod,
      baseUrl,
      token: input.token,
      allowPrivateNetwork: input.allowPrivateNetwork,
    });
  }

  async createConnection(
    principal: AuthPrincipal,
    input: CreateGitConnectionRequest,
  ): Promise<CreatedGitConnectionView> {
    const baseUrl = GitConnection.normalizeBaseUrl(input.provider, input.baseUrl);
    // 외부 HTTP 검증은 DB 트랜잭션 바깥에서 선행 실행한다.
    const verified = await this.gitHost.verifyConnection({
      provider: input.provider,
      authMethod: input.authMethod,
      baseUrl,
      token: input.token,
      allowPrivateNetwork: input.allowPrivateNetwork,
    });
    if (!verified.ok) {
      throw new BusinessException(
        CatalogErrorCode.GIT_VERIFY_FAILED,
        verified.errorMessage ?? "Git 호스팅 인증 검증에 실패했습니다.",
      );
    }

    const masterKey = GitConnectionService.masterSecret();
    const webhookSecret = `cowork_wh_${crypto.randomBytes(24).toString("hex")}`;
    const now = this.clock.now();

    const created = await this.tx.inWriteTx(async () => {
      const conn = GitConnection.create({
        id: crypto.randomUUID(),
        name: input.name,
        provider: input.provider,
        authMethod: input.authMethod,
        baseUrl,
        allowPrivateNetwork: input.allowPrivateNetwork,
        tokenEncrypted: encryptSecret(input.token, masterKey),
        tokenHint: maskSecretHint(input.token),
        appId: input.appId ?? null,
        installationId: input.installationId ?? null,
        webhookSecretEncrypted: encryptSecret(webhookSecret, masterKey),
        webhookSecretHint: maskSecretHint(webhookSecret),
        enabled: input.enabled,
        pollIntervalSeconds: input.pollIntervalSeconds,
        verifiedAccount: verified.account,
        verifiedAt: now,
        createdBy: principal.userId,
        now,
      });
      await this.gitRepo.save(conn);
      return conn;
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      action: "git.connection.created",
      targetType: "git_connection",
      targetId: created.id,
      metadata: {
        provider: created.provider,
        authMethod: created.authMethod,
        baseUrl: created.baseUrl,
      },
    });

    return {
      connection: GitConnectionService.toConnectionView(created, []),
      webhookSecret,
    };
  }

  async updateConnection(
    principal: AuthPrincipal,
    connectionId: string,
    input: UpdateGitConnectionRequest,
  ): Promise<GitConnectionView> {
    const existing = await this.tx.inReadTx(() => this.gitRepo.findById(connectionId));
    if (!existing) {
      throw new BusinessException(CatalogErrorCode.GIT_CONNECTION_NOT_FOUND);
    }

    const nextBaseUrl =
      input.baseUrl !== undefined
        ? GitConnection.normalizeBaseUrl(existing.provider, input.baseUrl)
        : existing.baseUrl;

    if (nextBaseUrl !== existing.baseUrl && !input.token) {
      throw new BusinessException(CatalogErrorCode.GIT_BASE_URL_TOKEN_REQUIRED);
    }

    const masterKey = GitConnectionService.masterSecret();
    const nextAuthMethod = input.authMethod ?? existing.authMethod;
    const nextAllowPrivate =
      input.allowPrivateNetwork !== undefined
        ? input.allowPrivateNetwork
        : existing.allowPrivateNetwork;

    let verifiedAccount: string | null = null;
    let reVerified = false;
    if (input.token || nextBaseUrl !== existing.baseUrl || input.authMethod !== undefined) {
      const tokenPlain = input.token ?? decryptSecret(existing.tokenEncrypted, masterKey);
      const verified = await this.gitHost.verifyConnection({
        provider: existing.provider,
        authMethod: nextAuthMethod,
        baseUrl: nextBaseUrl,
        token: tokenPlain,
        allowPrivateNetwork: nextAllowPrivate,
      });
      if (!verified.ok) {
        throw new BusinessException(
          CatalogErrorCode.GIT_VERIFY_FAILED,
          verified.errorMessage ?? "변경된 Git 호스팅 설정 검증에 실패했습니다.",
        );
      }
      verifiedAccount = verified.account;
      reVerified = true;
    }

    const now = this.clock.now();
    const updatedView = await this.tx.inWriteTx(async () => {
      const conn = await this.gitRepo.findById(connectionId);
      if (!conn) {
        throw new BusinessException(CatalogErrorCode.GIT_CONNECTION_NOT_FOUND);
      }
      conn.updateConfig(
        {
          name: input.name,
          authMethod: input.authMethod,
          baseUrl: input.baseUrl,
          allowPrivateNetwork: input.allowPrivateNetwork,
          tokenEncrypted: input.token ? encryptSecret(input.token, masterKey) : undefined,
          tokenHint: input.token ? maskSecretHint(input.token) : undefined,
          appId: input.appId,
          installationId: input.installationId,
          pollIntervalSeconds: input.pollIntervalSeconds,
          enabled: input.enabled,
        },
        now,
      );
      if (reVerified) {
        conn.markVerified(verifiedAccount, now);
      }
      await this.gitRepo.save(conn);
      const repos = await this.gitRepo.listReposByConnectionId(conn.id);
      return GitConnectionService.toConnectionView(conn, repos);
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      action: "git.connection.updated",
      targetType: "git_connection",
      targetId: connectionId,
      metadata: { baseUrl: updatedView.baseUrl, enabled: updatedView.enabled },
    });

    return updatedView;
  }

  async deleteConnection(principal: AuthPrincipal, connectionId: string): Promise<void> {
    const now = this.clock.now();
    await this.tx.inWriteTx(async () => {
      const conn = await this.gitRepo.findById(connectionId);
      if (!conn) {
        throw new BusinessException(CatalogErrorCode.GIT_CONNECTION_NOT_FOUND);
      }
      // 연결 삭제 시 이미 설치된 인앱의 OAuth를 끊지 않고 원본 연결 끊김 경고만 표시한다.
      const repos = await this.gitRepo.listReposByConnectionId(conn.id);
      for (const repo of repos) {
        const apps = await this.appRepo.listAppsBySourceRepoId(repo.id);
        for (const appRecord of apps) {
          appRecord.manifest.markSourceDisconnected(
            `Git 호스팅 연결('${conn.name}')이 삭제되었습니다.`,
            now,
          );
          await this.appRepo.saveManifest(appRecord.manifest);
        }
      }
      conn.softDelete(now);
      await this.gitRepo.save(conn);
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      action: "git.connection.deleted",
      targetType: "git_connection",
      targetId: connectionId,
    });
  }

  async rotateWebhookSecret(
    principal: AuthPrincipal,
    connectionId: string,
  ): Promise<RotatedWebhookSecretView> {
    const masterKey = GitConnectionService.masterSecret();
    const webhookSecret = `cowork_wh_${crypto.randomBytes(24).toString("hex")}`;
    const hint = maskSecretHint(webhookSecret);
    const now = this.clock.now();

    await this.tx.inWriteTx(async () => {
      const conn = await this.gitRepo.findById(connectionId);
      if (!conn) {
        throw new BusinessException(CatalogErrorCode.GIT_CONNECTION_NOT_FOUND);
      }
      conn.rotateWebhookSecret(encryptSecret(webhookSecret, masterKey), hint, now);
      await this.gitRepo.save(conn);
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      action: "git.connection.webhook_rotated",
      targetType: "git_connection",
      targetId: connectionId,
    });

    return {
      connectionId,
      webhookUrl: GitConnectionService.buildWebhookUrl(connectionId),
      webhookSecret,
      webhookSecretHint: hint,
    };
  }

  async browseRemoteRepos(
    connectionId: string,
    query: BrowseGitReposQuery,
  ): Promise<BrowseGitReposView> {
    const { conn, trackedSet } = await this.tx.inReadTx(async () => {
      const found = await this.gitRepo.findById(connectionId);
      if (!found) {
        throw new BusinessException(CatalogErrorCode.GIT_CONNECTION_NOT_FOUND);
      }
      const repos = await this.gitRepo.listReposByConnectionId(found.id);
      return {
        conn: found,
        trackedSet: new Set(repos.map((r) => r.repoFullName.toLowerCase())),
      };
    });

    const tokenPlain = decryptSecret(conn.tokenEncrypted, GitConnectionService.masterSecret());
    const result = await this.gitHost.listRepositories({
      provider: conn.provider,
      authMethod: conn.authMethod,
      baseUrl: conn.baseUrl,
      token: tokenPlain,
      allowPrivateNetwork: conn.allowPrivateNetwork,
      query: query.q,
      page: query.page,
      perPage: query.perPage,
    });

    return {
      items: result.items.map((item) => ({
        ...item,
        alreadyTracked: trackedSet.has(item.repoFullName.toLowerCase()),
      })),
      hasMore: result.hasMore,
    };
  }

  async addRepo(
    principal: AuthPrincipal,
    connectionId: string,
    input: AddGitRepoRequest,
  ): Promise<GitConnectionRepoView> {
    const now = this.clock.now();
    const created = await this.tx.inWriteTx(async () => {
      const conn = await this.gitRepo.findById(connectionId);
      if (!conn) {
        throw new BusinessException(CatalogErrorCode.GIT_CONNECTION_NOT_FOUND);
      }
      const existing = await this.gitRepo.findRepoByFullName(connectionId, input.repoFullName);
      if (existing) {
        throw new BusinessException(
          CommonErrorCode.CONFLICT,
          `저장소 '${input.repoFullName}'가 이미 연결되어 있습니다.`,
        );
      }
      const repo = GitConnectionRepo.create({
        id: crypto.randomUUID(),
        connectionId: conn.id,
        repoFullName: input.repoFullName,
        cloneUrl: input.cloneUrl,
        webUrl: input.webUrl ?? input.cloneUrl.replace(/\.git$/i, ""),
        defaultBranch: input.defaultBranch,
        isPrivate: input.isPrivate,
        enabled: true,
        now,
      });
      await this.gitRepo.saveRepo(repo);
      return repo;
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      action: "git.repo.added",
      targetType: "git_connection_repo",
      targetId: created.id,
      metadata: { connectionId, repoFullName: created.repoFullName },
    });

    if (input.syncImmediately) {
      try {
        await this.syncRepo(created.id, principal.userId);
      } catch {
        // 최초 추가 직후 동기화가 실패해도 저장소 등록 자체는 유지하고 상태에 오류를 남긴다.
      }
      const refreshed = await this.tx.inReadTx(() => this.gitRepo.findRepoById(created.id));
      if (refreshed) {
        return GitConnectionService.toRepoView(refreshed);
      }
    }

    return GitConnectionService.toRepoView(created);
  }

  async updateRepo(
    connectionId: string,
    repoId: string,
    input: UpdateGitRepoRequest,
  ): Promise<GitConnectionRepoView> {
    const now = this.clock.now();
    const updated = await this.tx.inWriteTx(async () => {
      const repo = await this.gitRepo.findRepoById(repoId);
      if (!repo || repo.connectionId !== connectionId) {
        throw new BusinessException(CatalogErrorCode.GIT_REPO_NOT_FOUND);
      }
      repo.updateSettings(
        { defaultBranch: input.defaultBranch, enabled: input.enabled },
        now,
      );
      await this.gitRepo.saveRepo(repo);
      return repo;
    });

    return GitConnectionService.toRepoView(updated);
  }

  async removeRepo(
    principal: AuthPrincipal,
    connectionId: string,
    repoId: string,
  ): Promise<void> {
    const now = this.clock.now();
    await this.tx.inWriteTx(async () => {
      const repo = await this.gitRepo.findRepoById(repoId);
      if (!repo || repo.connectionId !== connectionId) {
        throw new BusinessException(CatalogErrorCode.GIT_REPO_NOT_FOUND);
      }
      const apps = await this.appRepo.listAppsBySourceRepoId(repo.id);
      for (const appRecord of apps) {
        appRecord.manifest.markSourceDisconnected(
          `원본 저장소('${repo.repoFullName}') 추적이 해제되었습니다.`,
          now,
        );
        await this.appRepo.saveManifest(appRecord.manifest);
      }
      await this.gitRepo.deleteRepo(repo.id);
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      action: "git.repo.removed",
      targetType: "git_connection_repo",
      targetId: repoId,
      metadata: { connectionId },
    });
  }

  /**
   * 연결된 단일 저장소를 클론해 스킬·가이드·cowork-app.json·온톨로지를 자동 발견하고 반영합니다.
   * 네트워크 I/O와 CAS 블롭 저장은 반드시 DB 트랜잭션 바깥에서 선행 실행합니다.
   */
  async syncRepo(repoId: string, actorId: string | null): Promise<SyncGitRepoResultView> {
    const loaded = await this.tx.inReadTx(async () => {
      const repo = await this.gitRepo.findRepoById(repoId);
      if (!repo) return null;
      const conn = await this.gitRepo.findById(repo.connectionId);
      if (!conn) return null;
      return { repo, conn };
    });

    if (!loaded) {
      throw new BusinessException(CatalogErrorCode.GIT_REPO_NOT_FOUND);
    }

    const { repo, conn } = loaded;
    const tokenPlain = decryptSecret(conn.tokenEncrypted, GitConnectionService.masterSecret());

    let fetched: FetchedGitRepoAssets;
    try {
      fetched = await this.gitHost.fetchRepositoryAssets({
        provider: conn.provider,
        authMethod: conn.authMethod,
        baseUrl: conn.baseUrl,
        token: tokenPlain,
        allowPrivateNetwork: conn.allowPrivateNetwork,
        repoFullName: repo.repoFullName,
        cloneUrl: repo.cloneUrl,
        branch: repo.defaultBranch,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const failNow = this.clock.now();
      await this.tx.inWriteTx(async () => {
        repo.markSyncFailed(msg, failNow);
        await this.gitRepo.saveRepo(repo);
        // 토큰 만료·접근 실패 시 설치된 인앱의 OAuth는 유지하고 경고만 기록한다.
        const linkedApps = await this.appRepo.listAppsBySourceRepoId(repo.id);
        for (const appRecord of linkedApps) {
          appRecord.manifest.markSourceDisconnected(
            `원본 저장소 동기화 실패: ${msg.slice(0, 200)}`,
            failNow,
          );
          await this.appRepo.saveManifest(appRecord.manifest);
        }
      });
      throw new BusinessException(CatalogErrorCode.GIT_SYNC_FAILED, `동기화 실패: ${msg}`);
    }

    // CAS 블롭 디스크 저장은 DB 트랜잭션 진입 전에 선행 처리한다.
    const storedFilesBySlug = new Map<string, SkillFileInput[]>();
    const warnings: string[] = [];

    for (const skill of fetched.skills) {
      try {
        const prepared = prepareSkillFilePayloads(
          skill.files.map((f) => ({
            relPath: f.relPath,
            contentBase64: f.buffer.toString("base64"),
            executable: f.executable,
          })),
          `skill.${skill.slug}`,
        );
        const inputs: SkillFileInput[] = [];
        for (const file of prepared) {
          const stored = await this.blobStorage.putBlob(file.buffer);
          inputs.push({
            relPath: file.relPath,
            content: "",
            contentHash: file.contentHash,
            blobSha256: stored.sha256,
            mimeType: file.mimeType,
            sizeBytes: stored.sizeBytes,
            isBinary: file.isBinary,
            executable: file.executable,
            lineCount: file.lineCount,
          });
        }
        storedFilesBySlug.set(skill.slug, inputs);
      } catch (err) {
        warnings.push(
          `[첨부건너뜀:${skill.slug}] ${err instanceof Error ? err.message : String(err)}`,
        );
        storedFilesBySlug.set(skill.slug, []);
      }
    }

    const summary: GitRepoSyncSummary = {
      skills: 0,
      guides: 0,
      apps: 0,
      appsPendingInstall: 0,
      appsPendingReapproval: 0,
      ontology: 0,
    };

    const now = this.clock.now();
    await this.tx.inWriteTx(async () => {
      const activeSkillGuideKeys = new Set<string>();
      const activeAppSlugs = new Set<string>();

      // 1. 스킬 동기화 (skills/*/SKILL.md, .agents/skills/*/SKILL.md)
      for (const skill of fetched.skills) {
        const parsed = parseSkillMarkdown(skill.rawSkillMd);
        const fm = parsed.frontmatter;
        const description =
          typeof fm.description === "string" && fm.description.trim().length > 0
            ? fm.description.trim()
            : `${skill.slug} 스킬`;
        const title =
          typeof fm.title === "string" && fm.title.trim().length > 0
            ? fm.title.trim()
            : typeof fm.name === "string" && fm.name.trim().length > 0
              ? fm.name.trim()
              : skill.slug;

        const fileSet = new Set(skill.files.map((f) => f.relPath));
        const lint = lintSkillContent({
          slug: skill.slug,
          body: parsed.body,
          availableRelPaths: fileSet,
          description,
        });
        if (lint.errors.length > 0) {
          warnings.push(`[건너뜀:${skill.slug}] ${lint.errors.join("; ")}`);
          continue;
        }
        warnings.push(...lint.warnings.map((w) => `[${skill.slug}] ${w}`));

        const canonicalKey = CatalogItem.buildCanonicalKey("skill", skill.slug);
        activeSkillGuideKeys.add(canonicalKey);

        const existing = await this.itemRepo.findByCanonicalKey(canonicalKey);
        const rawRefs = Array.isArray(fm.refs)
          ? fm.refs.filter((r): r is string => typeof r === "string")
          : [];
        const existingLayer1 = await this.ontologyFacade.getEntitiesByKeys(rawRefs);
        const validRefs: EntityRefInput[] = rawRefs
          .filter((r) => existingLayer1.has(r))
          .map((r) => ({ targetEntityKey: r, refField: "refs" }));

        const activation =
          fm.activation && typeof fm.activation === "object"
            ? (fm.activation as Record<string, unknown>)
            : {};
        const version =
          typeof fm.version === "string" && fm.version.trim() ? fm.version.trim() : "0.1.0";
        const tags = Array.isArray(fm.tags)
          ? fm.tags.filter((t): t is string => typeof t === "string")
          : [];
        const sourceWebUrl = GitConnectionService.buildBlobWebUrl(
          conn.provider,
          repo.webUrl,
          repo.defaultBranch,
          skill.sourcePath,
        );

        let item: CatalogItem;
        if (existing) {
          // 사내 저장소 스킬이 동일 슬러그의 공식/외부 피드를 자연스럽게 우선(Override)한다.
          existing.update(
            {
              title,
              description,
              visibility: repo.isPrivate ? "org_private" : "public",
              origin: "synced",
              sourceRepoId: repo.id,
              sourcePath: skill.sourcePath,
              sourceOrigin: "org",
              audience: coerceAudience(fm.audience),
              runtime: coerceRuntime(fm.runtime),
              autonomy: coerceAutonomy(fm.autonomy),
              tier: coerceTier(fm.tier),
              status: "verified",
              version,
              homepageUrl: sourceWebUrl,
              activation,
              tags: [...tags, repo.repoFullName.split("/").pop() ?? "org"],
              spec: {
                frontmatter: fm,
                sourceCommit: fetched.commitSha,
                sourceRepo: repo.repoFullName,
                sourcePath: skill.sourcePath,
              },
              contentBody: parsed.body,
            },
            actorId,
            now,
          );
          item = existing;
        } else {
          item = CatalogItem.create({
            id: crypto.randomUUID(),
            itemType: "skill",
            slug: skill.slug,
            title,
            description,
            visibility: repo.isPrivate ? "org_private" : "public",
            origin: "synced",
            feedSourceId: null,
            sourceRepoId: repo.id,
            sourcePath: skill.sourcePath,
            sourceOrigin: "org",
            audience: coerceAudience(fm.audience),
            runtime: coerceRuntime(fm.runtime),
            autonomy: coerceAutonomy(fm.autonomy),
            tier: coerceTier(fm.tier),
            status: "verified",
            version,
            iconUrl: null,
            homepageUrl: sourceWebUrl,
            screenshots: [],
            activation,
            tags: [...tags, repo.repoFullName.split("/").pop() ?? "org"],
            spec: {
              frontmatter: fm,
              sourceCommit: fetched.commitSha,
              sourceRepo: repo.repoFullName,
              sourcePath: skill.sourcePath,
            },
            contentBody: parsed.body,
            actorId,
            now,
          });
        }

        await this.itemRepo.save(item);
        await this.itemRepo.replaceSkillFiles(
          item.id,
          storedFilesBySlug.get(skill.slug) ?? [],
          now,
        );
        await this.itemRepo.replaceEntityRefs(item.id, validRefs, now);
        summary.skills++;
      }

      // 2. 가이드 동기화 (guides/*.md, docs/guides/*.md)
      for (const guide of fetched.guides) {
        const parsed = parseSkillMarkdown(guide.rawMarkdown);
        const fm = parsed.frontmatter;
        const title =
          typeof fm.title === "string" && fm.title.trim()
            ? fm.title.trim()
            : GitConnectionService.extractHeadingTitle(parsed.body) ?? guide.slug;
        const description =
          typeof fm.description === "string" && fm.description.trim()
            ? fm.description.trim()
            : `${title} 상시 개발·운영 가이드`;
        const version =
          typeof fm.version === "string" && fm.version.trim() ? fm.version.trim() : "0.1.0";
        const canonicalKey = CatalogItem.buildCanonicalKey("guide", guide.slug);
        activeSkillGuideKeys.add(canonicalKey);

        const sourceWebUrl = GitConnectionService.buildBlobWebUrl(
          conn.provider,
          repo.webUrl,
          repo.defaultBranch,
          guide.sourcePath,
        );
        const existing = await this.itemRepo.findByCanonicalKey(canonicalKey);
        if (existing) {
          existing.update(
            {
              title,
              description,
              visibility: repo.isPrivate ? "org_private" : "public",
              origin: "synced",
              sourceRepoId: repo.id,
              sourcePath: guide.sourcePath,
              sourceOrigin: "org",
              runtime: "workspace",
              status: "verified",
              version,
              homepageUrl: sourceWebUrl,
              spec: {
                frontmatter: fm,
                sourceCommit: fetched.commitSha,
                sourceRepo: repo.repoFullName,
                sourcePath: guide.sourcePath,
              },
              contentBody: parsed.body,
            },
            actorId,
            now,
          );
          await this.itemRepo.save(existing);
        } else {
          const item = CatalogItem.create({
            id: crypto.randomUUID(),
            itemType: "guide",
            slug: guide.slug,
            title,
            description,
            visibility: repo.isPrivate ? "org_private" : "public",
            origin: "synced",
            feedSourceId: null,
            sourceRepoId: repo.id,
            sourcePath: guide.sourcePath,
            sourceOrigin: "org",
            audience: "dev",
            runtime: "workspace",
            autonomy: null,
            tier: null,
            status: "verified",
            version,
            iconUrl: null,
            homepageUrl: sourceWebUrl,
            screenshots: [],
            activation: {},
            tags: ["guide", repo.repoFullName.split("/").pop() ?? "org"],
            spec: {
              frontmatter: fm,
              sourceCommit: fetched.commitSha,
              sourceRepo: repo.repoFullName,
              sourcePath: guide.sourcePath,
            },
            contentBody: parsed.body,
            actorId,
            now,
          });
          await this.itemRepo.save(item);
        }
        summary.guides++;
      }

      // 3. 원본 저장소에서 삭제된 스킬·가이드는 소프트 삭제 처리
      const previouslySyncedItems = await this.itemRepo.listBySourceRepoId(repo.id);
      for (const prev of previouslySyncedItems) {
        if (
          (prev.itemType === "skill" || prev.itemType === "guide") &&
          !activeSkillGuideKeys.has(prev.canonicalKey)
        ) {
          prev.softDelete(actorId, now);
          await this.itemRepo.save(prev);
        }
      }

      // 4. 인앱(cowork-app.json) 자동 발견 + 3중 보안 경계
      for (const appAsset of fetched.apps) {
        let parsedApp;
        try {
          parsedApp = parseCoworkAppJson(appAsset.rawJson, appAsset.sourcePath);
        } catch (err) {
          warnings.push(
            `[앱건너뜀:${appAsset.sourcePath}] ${err instanceof Error ? err.message : String(err)}`,
          );
          continue;
        }

        activeAppSlugs.add(parsedApp.slug);
        const sourceWebUrl = GitConnectionService.buildBlobWebUrl(
          conn.provider,
          repo.webUrl,
          repo.defaultBranch,
          parsedApp.sourcePath,
        );
        const existingApp = await this.appRepo.findAppBySlug(parsedApp.slug);

        if (!existingApp) {
          // 보안 경계 1: 최초 감지된 인앱은 미설치(pending_install) 대기로 등록하며 OAuth 클라이언트를 발급하지 않는다.
          const item = CatalogItem.create({
            id: crypto.randomUUID(),
            itemType: "app",
            slug: parsedApp.slug,
            title: parsedApp.title,
            description: parsedApp.description,
            visibility: repo.isPrivate ? "org_private" : "public",
            origin: "synced",
            feedSourceId: null,
            sourceRepoId: repo.id,
            sourcePath: parsedApp.sourcePath,
            sourceOrigin: "org",
            audience: "all",
            runtime: "universal",
            autonomy: null,
            tier: null,
            status: "needs-review",
            version: parsedApp.version,
            iconUrl: parsedApp.iconUrl,
            homepageUrl: parsedApp.homepageUrl ?? sourceWebUrl,
            screenshots: [],
            activation: {},
            tags: parsedApp.tags,
            spec: {
              launchUrl: parsedApp.launchUrl,
              adminUrl: parsedApp.adminUrl,
              mcpUrl: parsedApp.mcpUrl,
              authMode: parsedApp.authMode,
              capabilities: parsedApp.capabilities,
              redirectUris: parsedApp.redirectUris,
              sourceRepo: repo.repoFullName,
              sourcePath: parsedApp.sourcePath,
              sourceCommit: fetched.commitSha,
            },
            contentBody: null,
            actorId,
            now,
          });
          const manifest = AppManifest.create({
            catalogItemId: item.id,
            launchUrl: parsedApp.launchUrl,
            adminUrl: parsedApp.adminUrl,
            mcpUrl: parsedApp.mcpUrl,
            allowedOrigins: parsedApp.allowedOrigins,
            authMode: parsedApp.authMode,
            oauthClientId: null,
            requestedScopes: parsedApp.requestedScopes,
            capabilities: parsedApp.capabilities,
            approvalStatus: "pending_install",
            sourceRepoId: repo.id,
            sourcePath: parsedApp.sourcePath,
            now,
          });
          await this.itemRepo.save(item);
          await this.appRepo.saveManifest(manifest);
          summary.apps++;
          summary.appsPendingInstall++;
          continue;
        }

        if (existingApp.manifest.approvalStatus === "pending_install") {
          existingApp.item.update(
            {
              title: parsedApp.title,
              description: parsedApp.description,
              version: parsedApp.version,
              iconUrl: parsedApp.iconUrl,
              homepageUrl: parsedApp.homepageUrl ?? sourceWebUrl,
              tags: parsedApp.tags,
              sourceRepoId: repo.id,
              sourcePath: parsedApp.sourcePath,
              sourceOrigin: "org",
              spec: {
                ...existingApp.item.spec,
                launchUrl: parsedApp.launchUrl,
                adminUrl: parsedApp.adminUrl,
                mcpUrl: parsedApp.mcpUrl,
                authMode: parsedApp.authMode,
                capabilities: parsedApp.capabilities,
                redirectUris: parsedApp.redirectUris,
                sourceRepo: repo.repoFullName,
                sourcePath: parsedApp.sourcePath,
                sourceCommit: fetched.commitSha,
              },
            },
            actorId,
            now,
          );
          existingApp.manifest.update(
            {
              launchUrl: parsedApp.launchUrl,
              adminUrl: parsedApp.adminUrl,
              mcpUrl: parsedApp.mcpUrl,
              allowedOrigins: parsedApp.allowedOrigins,
              authMode: parsedApp.authMode,
              requestedScopes: parsedApp.requestedScopes,
              capabilities: parsedApp.capabilities,
              sourceRepoId: repo.id,
              sourcePath: parsedApp.sourcePath,
            },
            now,
          );
          existingApp.manifest.clearSourceDisconnected(now);
          await this.itemRepo.save(existingApp.item);
          await this.appRepo.saveManifest(existingApp.manifest);
          summary.apps++;
          summary.appsPendingInstall++;
          continue;
        }

        // 보안 경계 2: 이미 승인·설치된 앱의 스코프 증가 또는 Origin 변경 시 자동 반영을 차단하고 재승인 대기열에 보관한다.
        const escalationReasons = detectAppSecurityEscalation(existingApp.manifest, parsedApp);
        if (escalationReasons.length > 0) {
          existingApp.manifest.queueReapproval(
            {
              title: parsedApp.title,
              description: parsedApp.description,
              version: parsedApp.version,
              iconUrl: parsedApp.iconUrl,
              homepageUrl: parsedApp.homepageUrl ?? sourceWebUrl,
              tags: parsedApp.tags,
              launchUrl: parsedApp.launchUrl,
              adminUrl: parsedApp.adminUrl,
              mcpUrl: parsedApp.mcpUrl,
              allowedOrigins: parsedApp.allowedOrigins,
              redirectUris: parsedApp.redirectUris,
              authMode: parsedApp.authMode,
              requestedScopes: parsedApp.requestedScopes,
              capabilities: parsedApp.capabilities,
              reasons: escalationReasons,
              detectedCommit: fetched.commitSha,
              detectedAt: now.toISOString(),
            },
            now,
          );
          await this.appRepo.saveManifest(existingApp.manifest);
          warnings.push(`[재승인필요:${parsedApp.slug}] ${escalationReasons.join(" ")}`);
          summary.apps++;
          summary.appsPendingReapproval++;
        } else {
          existingApp.item.update(
            {
              title: parsedApp.title,
              description: parsedApp.description,
              version: parsedApp.version,
              iconUrl: parsedApp.iconUrl,
              homepageUrl: parsedApp.homepageUrl ?? sourceWebUrl,
              tags: parsedApp.tags,
              sourceRepoId: repo.id,
              sourcePath: parsedApp.sourcePath,
              sourceOrigin: "org",
              spec: {
                ...existingApp.item.spec,
                launchUrl: parsedApp.launchUrl,
                adminUrl: parsedApp.adminUrl,
                mcpUrl: parsedApp.mcpUrl,
                authMode: parsedApp.authMode,
                capabilities: parsedApp.capabilities,
                redirectUris: parsedApp.redirectUris,
                sourceRepo: repo.repoFullName,
                sourcePath: parsedApp.sourcePath,
                sourceCommit: fetched.commitSha,
              },
            },
            actorId,
            now,
          );
          existingApp.manifest.update(
            {
              launchUrl: parsedApp.launchUrl,
              adminUrl: parsedApp.adminUrl,
              mcpUrl: parsedApp.mcpUrl,
              allowedOrigins: parsedApp.allowedOrigins,
              authMode: parsedApp.authMode,
              requestedScopes: parsedApp.requestedScopes,
              capabilities: parsedApp.capabilities,
              sourceRepoId: repo.id,
              sourcePath: parsedApp.sourcePath,
            },
            now,
          );
          if (existingApp.manifest.approvalStatus === "pending_reapproval") {
            existingApp.manifest.rejectPendingUpdate(now);
          }
          existingApp.manifest.clearSourceDisconnected(now);
          await this.itemRepo.save(existingApp.item);
          await this.appRepo.saveManifest(existingApp.manifest);
          summary.apps++;
        }
      }

      // 보안 경계 3: 원본 저장소에서 cowork-app.json이 사라진 설치 앱은 OAuth를 유지하고 경고만 표시한다.
      const prevApps = await this.appRepo.listAppsBySourceRepoId(repo.id);
      for (const prevApp of prevApps) {
        if (!activeAppSlugs.has(prevApp.item.slug)) {
          prevApp.manifest.markSourceDisconnected(
            `원본 저장소(${repo.repoFullName})에서 ${prevApp.manifest.sourcePath ?? "cowork-app.json"} 파일을 찾을 수 없습니다.`,
            now,
          );
          await this.appRepo.saveManifest(prevApp.manifest);
        }
      }
    });

    // 5. 온톨로지 동기화 (ontology/**/*.yaml) — 별도 컨텍스트 퍼사드로 위임
    if (fetched.ontologyFiles.length > 0) {
      try {
        const ontRes = await this.ontologyFacade.syncFromGitYaml(fetched.ontologyFiles, actorId);
        summary.ontology = ontRes.created + ontRes.updated;
        warnings.push(...ontRes.warnings);
      } catch (err) {
        warnings.push(
          `[온톨로지건너뜀] ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    await this.tx.inWriteTx(async () => {
      const freshRepo = await this.gitRepo.findRepoById(repo.id);
      if (freshRepo) {
        freshRepo.markSyncSuccess(
          { commitSha: fetched.commitSha, summary },
          this.clock.now(),
        );
        await this.gitRepo.saveRepo(freshRepo);
      }
    });

    return {
      repoId: repo.id,
      repoFullName: repo.repoFullName,
      commitSha: fetched.commitSha,
      summary,
      warnings,
    };
  }

  /**
   * GitHub · GitLab · Gitea 웹훅 서명을 검증하고 일치하는 추적 저장소를 즉시 재동기화합니다.
   */
  async handleWebhook(params: {
    connectionId: string;
    headers: Readonly<Record<string, string | undefined>>;
    rawBody: string;
    payload: Record<string, unknown>;
  }): Promise<WebhookHandleResultView> {
    const conn = await this.tx.inReadTx(() => this.gitRepo.findById(params.connectionId));
    if (!conn || !conn.enabled) {
      throw new BusinessException(CatalogErrorCode.GIT_CONNECTION_NOT_FOUND);
    }

    const secretPlain = decryptSecret(
      conn.webhookSecretEncrypted,
      GitConnectionService.masterSecret(),
    );
    const valid = verifyGitWebhookSignature({
      provider: conn.provider,
      secret: secretPlain,
      rawBody: params.rawBody,
      headers: params.headers,
    });
    if (!valid) {
      throw new BusinessException(CatalogErrorCode.GIT_WEBHOOK_INVALID_SIGNATURE);
    }

    const pushInfo = extractWebhookPushInfo(conn.provider, params.payload);
    if (!pushInfo.repoFullName) {
      return {
        accepted: true,
        repoFullName: null,
        synced: false,
        message: "핑 또는 비푸시 웹훅 이벤트가 정상 검증되었습니다.",
      };
    }

    const repo = await this.tx.inReadTx(() =>
      this.gitRepo.findRepoByFullName(conn.id, pushInfo.repoFullName!),
    );
    if (!repo || !repo.enabled) {
      return {
        accepted: true,
        repoFullName: pushInfo.repoFullName,
        synced: false,
        message: "추적 대상이 아닌 저장소 이벤트입니다.",
      };
    }

    if (pushInfo.ref && pushInfo.ref !== `refs/heads/${repo.defaultBranch}`) {
      return {
        accepted: true,
        repoFullName: repo.repoFullName,
        synced: false,
        message: `추적 브랜치(${repo.defaultBranch})와 다른 브랜치(${pushInfo.ref}) 푸시이므로 건너뛰었습니다.`,
      };
    }

    await this.syncRepo(repo.id, null);
    return {
      accepted: true,
      repoFullName: repo.repoFullName,
      synced: true,
      message: `${repo.repoFullName} 저장소를 웹훅으로 즉시 동기화했습니다.`,
    };
  }

  /**
   * 방화벽으로 웹훅을 받지 못하는 환경을 위해 ETag / 최신 커밋 SHA 변경 여부만 가볍게 확인한 뒤 변경된 저장소만 동기화합니다.
   */
  async pollDueRepositories(): Promise<number> {
    const entries = await this.tx.inReadTx(() => this.gitRepo.listAllEnabledRepos());
    const nowMs = this.clock.now().getTime();
    let syncedCount = 0;

    for (const { connection, repo } of entries) {
      const lastPolledMs = this.lastPolledAtMs.get(repo.id) ?? 0;
      const lastDbMs = Math.max(
        repo.lastSyncedAt ? repo.lastSyncedAt.getTime() : 0,
        repo.lastSyncStatus === "failed" ? repo.updatedAt.getTime() : 0,
      );
      const lastAttemptMs = Math.max(lastPolledMs, lastDbMs);
      const failedStreak = this.failedStreakByRepo.get(repo.id) ?? 0;
      const minIntervalSeconds =
        failedStreak > 0 || repo.lastSyncStatus === "failed"
          ? Math.max(connection.pollIntervalSeconds, GitConnectionService.ERROR_BACKOFF_MIN_SECONDS)
          : connection.pollIntervalSeconds;
      if (nowMs - lastAttemptMs < minIntervalSeconds * 1000) {
        continue;
      }

      this.lastPolledAtMs.set(repo.id, nowMs);
      try {
        const tokenPlain = decryptSecret(
          connection.tokenEncrypted,
          GitConnectionService.masterSecret(),
        );
        const head = await this.gitHost.checkLatestCommit({
          provider: connection.provider,
          authMethod: connection.authMethod,
          baseUrl: connection.baseUrl,
          token: tokenPlain,
          allowPrivateNetwork: connection.allowPrivateNetwork,
          repoFullName: repo.repoFullName,
          branch: repo.defaultBranch,
          lastEtag: repo.lastEtag,
        });

        this.failedStreakByRepo.delete(repo.id);
        if (
          head.unchanged ||
          (head.commitSha && repo.lastSyncedCommit && head.commitSha === repo.lastSyncedCommit)
        ) {
          continue;
        }

        await this.syncRepo(repo.id, null);
        if (head.etag) {
          await this.tx.inWriteTx(async () => {
            const fresh = await this.gitRepo.findRepoById(repo.id);
            if (fresh) {
              fresh.markSyncSuccess(
                {
                  commitSha: fresh.lastSyncedCommit ?? head.commitSha ?? "",
                  etag: head.etag,
                  summary: { ...fresh.lastSyncSummary },
                },
                this.clock.now(),
              );
              await this.gitRepo.saveRepo(fresh);
            }
          });
        }
        syncedCount++;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.failedStreakByRepo.set(repo.id, failedStreak + 1);
        // 개별 저장소 폴링 오류는 DB에 상태와 백오프 기준 시각을 남기고 다음 주기에 재시도한다.
        try {
          await this.tx.inWriteTx(async () => {
            const fresh = await this.gitRepo.findRepoById(repo.id);
            if (fresh) {
              fresh.markSyncFailed(message, this.clock.now());
              await this.gitRepo.saveRepo(fresh);
            }
          });
        } catch (persistErr) {
          this.logger.warn(
            `Git 저장소 폴링 실패 상태 저장 오류(${repo.repoFullName}): ${persistErr instanceof Error ? persistErr.message : String(persistErr)}`,
          );
        }
        this.logger.warn(`Git 저장소 폴링 실패(${repo.repoFullName}): ${message}`);
      }
    }

    return syncedCount;
  }

  private static masterSecret(): string {
    const env = getEnv();
    return env.COWORK_SECRET_KEY ?? env.SESSION_SECRET;
  }

  private static buildWebhookUrl(connectionId: string): string {
    const publicUrl = getEnv().COWORK_PUBLIC_URL.replace(/\/+$/, "");
    return `${publicUrl}/api/v1/webhooks/git/${connectionId}`;
  }

  private static buildBlobWebUrl(
    provider: GitConnection["provider"],
    repoWebUrl: string,
    branch: string,
    relPath: string,
  ): string {
    const base = repoWebUrl.replace(/\/+$/, "");
    const cleanPath = relPath.replace(/^\/+/, "");
    if (provider === "gitlab") {
      return `${base}/-/blob/${encodeURIComponent(branch)}/${cleanPath}`;
    }
    if (provider === "gitea") {
      return `${base}/src/branch/${encodeURIComponent(branch)}/${cleanPath}`;
    }
    return `${base}/blob/${encodeURIComponent(branch)}/${cleanPath}`;
  }

  private static extractHeadingTitle(markdown: string): string | null {
    const match = /^#\s+(.+)$/m.exec(markdown);
    return match?.[1]?.trim().slice(0, 120) || null;
  }

  private static toRepoView(repo: GitConnectionRepo): GitConnectionRepoView {
    return {
      id: repo.id,
      connectionId: repo.connectionId,
      repoFullName: repo.repoFullName,
      cloneUrl: repo.cloneUrl,
      webUrl: repo.webUrl,
      defaultBranch: repo.defaultBranch,
      isPrivate: repo.isPrivate,
      enabled: repo.enabled,
      lastSyncedCommit: repo.lastSyncedCommit,
      lastSyncedAt: repo.lastSyncedAt?.toISOString() ?? null,
      lastSyncStatus: repo.lastSyncStatus,
      lastSyncError: repo.lastSyncError,
      lastSyncSummary: { ...repo.lastSyncSummary },
      createdAt: repo.createdAt.toISOString(),
      updatedAt: repo.updatedAt.toISOString(),
    };
  }

  private static toConnectionView(
    conn: GitConnection,
    repos: ReadonlyArray<GitConnectionRepo>,
  ): GitConnectionView {
    return {
      id: conn.id,
      name: conn.name,
      provider: conn.provider,
      authMethod: conn.authMethod,
      baseUrl: conn.baseUrl,
      allowPrivateNetwork: conn.allowPrivateNetwork,
      tokenHint: conn.tokenHint,
      appId: conn.appId,
      installationId: conn.installationId,
      webhookUrl: GitConnectionService.buildWebhookUrl(conn.id),
      webhookSecretHint: conn.webhookSecretHint,
      enabled: conn.enabled,
      pollIntervalSeconds: conn.pollIntervalSeconds,
      verifiedAccount: conn.verifiedAccount,
      verifiedAt: conn.verifiedAt?.toISOString() ?? null,
      lastError: conn.lastError,
      repos: repos.map((r) => GitConnectionService.toRepoView(r)),
      createdAt: conn.createdAt.toISOString(),
      updatedAt: conn.updatedAt.toISOString(),
    };
  }
}
