import crypto from "node:crypto";
import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import { ALL_OAUTH_SCOPES, type OAuthScope } from "../../../identity";
import type {
  AppAuthMode,
  AppBrowserPermission,
  AppCapability,
  AppManifest,
} from "../app/app-manifest";
import type { GitProvider } from "./git-connection";

export interface ParsedFellowAppManifest {
  schemaVersion: number;
  slug: string;
  title: string;
  description: string;
  version: string;
  iconUrl: string | null;
  homepageUrl: string | null;
  launchUrl: string;
  adminUrl: string | null;
  mcpUrl: string | null;
  allowedOrigins: string[];
  redirectUris: string[];
  authMode: AppAuthMode;
  requestedScopes: OAuthScope[];
  browserPermissions: AppBrowserPermission[];
  capabilities: AppCapability[];
  tags: string[];
  sourcePath: string;
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VALID_CAPABILITIES = new Set<AppCapability>(["ui", "mcp", "a2ui", "skill"]);
const VALID_BROWSER_PERMISSIONS = new Set<string>(["microphone"] satisfies AppBrowserPermission[]);
const BROWSER_PERMISSION_LABELS: Record<AppBrowserPermission, string> = {
  microphone: "마이크",
};
const VALID_SCOPES = new Set<string>(ALL_OAUTH_SCOPES);

function parseHttpUrlStrict(raw: unknown, field: string, sourcePath: string): URL {
  if (typeof raw !== "string" || !raw.trim()) {
    throw new DomainRuleViolation(`${sourcePath}: '${field}' URL이 필요합니다.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new DomainRuleViolation(`${sourcePath}: '${field}' URL 형식이 올바르지 않습니다.`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new DomainRuleViolation(`${sourcePath}: '${field}'는 http 또는 https만 허용됩니다.`);
  }
  return parsed;
}

function parseOptionalHttpUrl(raw: unknown, field: string, sourcePath: string): URL | null {
  if (raw === undefined || raw === null || raw === "") return null;
  return parseHttpUrlStrict(raw, field, sourcePath);
}

/**
 * 저장소의 fellow-app.json(또는 하위 호환 cowork-app.json · coop-app.json)을 파싱·검증해 Fellow 인앱 매니페스트 규격으로 정규화합니다.
 */
export function parseFellowAppJson(rawJson: string, sourcePath: string): ParsedFellowAppManifest {
  let doc: unknown;
  try {
    doc = JSON.parse(rawJson);
  } catch {
    throw new DomainRuleViolation(`${sourcePath}: 올바른 JSON 형식이 아닙니다.`);
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    throw new DomainRuleViolation(`${sourcePath}: 최상위 값은 JSON 객체여야 합니다.`);
  }

  const record = doc as Record<string, unknown>;
  const schemaVersion =
    typeof record.schemaVersion === "number" && Number.isInteger(record.schemaVersion)
      ? record.schemaVersion
      : 1;

  const slug = typeof record.slug === "string" ? record.slug.trim().toLowerCase() : "";
  if (!SLUG_RE.test(slug) || slug.length < 2 || slug.length > 64) {
    throw new DomainRuleViolation(
      `${sourcePath}: slug는 2~64자 영문 소문자·숫자·하이픈 형식이어야 합니다.`,
    );
  }

  const title = typeof record.title === "string" ? record.title.trim() : "";
  const description = typeof record.description === "string" ? record.description.trim() : "";
  if (!title || !description) {
    throw new DomainRuleViolation(`${sourcePath}: title과 description은 필수입니다.`);
  }

  const version =
    typeof record.version === "string" && record.version.trim()
      ? record.version.trim().slice(0, 40)
      : "1.0.0";

  const launchParsed = parseHttpUrlStrict(record.launchUrl, "launchUrl", sourcePath);
  const adminParsed = parseOptionalHttpUrl(record.adminUrl, "adminUrl", sourcePath);
  const mcpParsed = parseOptionalHttpUrl(record.mcpUrl, "mcpUrl", sourcePath);
  const iconParsed = parseOptionalHttpUrl(record.iconUrl, "iconUrl", sourcePath);
  const homepageParsed = parseOptionalHttpUrl(record.homepageUrl, "homepageUrl", sourcePath);

  const authMode: AppAuthMode = record.authMode === "oauth" ? "oauth" : "none";

  const originSet = new Set<string>([launchParsed.origin]);
  if (adminParsed) originSet.add(adminParsed.origin);
  if (Array.isArray(record.allowedOrigins)) {
    for (const rawOrigin of record.allowedOrigins) {
      if (typeof rawOrigin === "string" && rawOrigin.trim()) {
        originSet.add(parseHttpUrlStrict(rawOrigin, "allowedOrigins", sourcePath).origin);
      }
    }
  }

  const redirectUris: string[] = [];
  if (Array.isArray(record.redirectUris)) {
    for (const rawUri of record.redirectUris) {
      if (typeof rawUri === "string" && rawUri.trim()) {
        redirectUris.push(parseHttpUrlStrict(rawUri, "redirectUris", sourcePath).toString());
      }
    }
  }

  const requestedScopes: OAuthScope[] =
    authMode === "oauth"
      ? Array.from(
          new Set(
            (Array.isArray(record.requestedScopes) ? record.requestedScopes : []).filter(
              (s): s is OAuthScope => typeof s === "string" && VALID_SCOPES.has(s),
            ),
          ),
        )
      : [];
  if (authMode === "oauth" && requestedScopes.length === 0) {
    requestedScopes.push("identity:read");
  }

  const browserPermissions = Array.from(
    new Set(
      (Array.isArray(record.browserPermissions) ? record.browserPermissions : []).filter(
        (p): p is AppBrowserPermission =>
          typeof p === "string" && VALID_BROWSER_PERMISSIONS.has(p),
      ),
    ),
  );

  const rawCaps = (Array.isArray(record.capabilities) ? record.capabilities : []).filter(
    (c): c is AppCapability =>
      typeof c === "string" && VALID_CAPABILITIES.has(c as AppCapability),
  );
  const capSet = new Set<AppCapability>(rawCaps.length > 0 ? rawCaps : ["ui"]);
  if (mcpParsed) {
    capSet.add("mcp");
  }

  const tags = Array.from(
    new Set(
      (Array.isArray(record.tags) ? record.tags : [])
        .filter((t): t is string => typeof t === "string")
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 20),
    ),
  );

  return {
    schemaVersion,
    slug,
    title: title.slice(0, 120),
    description: description.slice(0, 500),
    version,
    iconUrl: iconParsed ? iconParsed.toString() : null,
    homepageUrl: homepageParsed ? homepageParsed.toString() : null,
    launchUrl: launchParsed.toString(),
    adminUrl: adminParsed ? adminParsed.toString() : null,
    mcpUrl: mcpParsed ? mcpParsed.toString() : null,
    allowedOrigins: Array.from(originSet),
    redirectUris: Array.from(new Set(redirectUris)),
    authMode,
    requestedScopes,
    browserPermissions,
    capabilities: Array.from(capSet),
    tags,
    sourcePath,
  };
}

function originOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function normalizeUrlForCompare(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url.trim()).toString();
  } catch {
    return url.trim();
  }
}

/**
 * 이미 승인·설치된 인앱에 대해 Git 푸시로 전달된 새 매니페스트가 보안 경계를 넘는지 판정합니다.
 * ADR-0021: launchUrl·mcpUrl은 경로(path)까지 포함한 전체 URL 변경을 재승인 사유로 검출합니다.
 */
export function detectAppSecurityEscalation(
  current: Pick<
    AppManifest,
    | "launchUrl"
    | "adminUrl"
    | "mcpUrl"
    | "allowedOrigins"
    | "authMode"
    | "requestedScopes"
    | "browserPermissions"
  >,
  incoming: Pick<
    ParsedFellowAppManifest,
    | "launchUrl"
    | "adminUrl"
    | "mcpUrl"
    | "allowedOrigins"
    | "authMode"
    | "requestedScopes"
    | "browserPermissions"
  >,
): string[] {
  const reasons: string[] = [];

  const curLaunchUrl = normalizeUrlForCompare(current.launchUrl);
  const nextLaunchUrl = normalizeUrlForCompare(incoming.launchUrl);
  if (curLaunchUrl !== nextLaunchUrl) {
    reasons.push(
      `실행 주소(launchUrl)가 변경되었습니다 (${curLaunchUrl ?? "없음"} → ${nextLaunchUrl ?? "없음"}).`,
    );
  }

  const curAdminOrigin = originOf(current.adminUrl);
  const nextAdminOrigin = originOf(incoming.adminUrl);
  if (nextAdminOrigin && nextAdminOrigin !== curAdminOrigin) {
    reasons.push(
      `관리 화면(adminUrl) 도메인이 변경되었습니다 (${curAdminOrigin ?? "없음"} → ${nextAdminOrigin}).`,
    );
  }

  const curMcpUrl = normalizeUrlForCompare(current.mcpUrl);
  const nextMcpUrl = normalizeUrlForCompare(incoming.mcpUrl);
  if (nextMcpUrl !== curMcpUrl && (nextMcpUrl !== null || curMcpUrl !== null)) {
    reasons.push(
      `MCP 서버 주소(mcpUrl)가 변경되었습니다 (${curMcpUrl ?? "없음"} → ${nextMcpUrl ?? "없음"}).`,
    );
  }

  const currentOriginSet = new Set(current.allowedOrigins);
  const addedOrigins = incoming.allowedOrigins.filter((o) => !currentOriginSet.has(o));
  if (addedOrigins.length > 0) {
    reasons.push(`허용 Origin이 새로 추가되었습니다 (${addedOrigins.join(", ")}).`);
  }

  if (current.authMode === "none" && incoming.authMode === "oauth") {
    reasons.push("인증 모드가 무인증에서 OAuth 2.0 SSO로 승격되었습니다.");
  }

  const currentScopeSet = new Set<string>(current.requestedScopes);
  const addedScopes = incoming.requestedScopes.filter((s) => !currentScopeSet.has(s));
  if (addedScopes.length > 0) {
    reasons.push(`요청 OAuth 스코프가 추가되었습니다 (${addedScopes.join(", ")}).`);
  }

  const currentPermissionSet = new Set<string>(current.browserPermissions);
  const addedPermissions = incoming.browserPermissions.filter((p) => !currentPermissionSet.has(p));
  if (addedPermissions.length > 0) {
    reasons.push(
      `기기 권한이 추가되었습니다 (${addedPermissions.map((p) => BROWSER_PERMISSION_LABELS[p]).join(", ")}).`,
    );
  }

  return reasons;
}

function timingSafeCompareText(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * GitHub · GitLab · Gitea 웹훅 서명 헤더를 상수 시간 비교로 검증합니다.
 */
export function verifyGitWebhookSignature(params: {
  provider: GitProvider;
  secret: string;
  rawBody: string;
  headers: Readonly<Record<string, string | undefined>>;
}): boolean {
  if (!params.secret) return false;

  const normalizedHeaders: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(params.headers)) {
    normalizedHeaders[k.toLowerCase()] = v;
  }

  if (params.provider === "gitlab") {
    const token = normalizedHeaders["x-gitlab-token"] ?? "";
    return Boolean(token) && timingSafeCompareText(token, params.secret);
  }

  const expectedHex = crypto
    .createHmac("sha256", params.secret)
    .update(params.rawBody, "utf8")
    .digest("hex");

  if (params.provider === "github") {
    const sig = normalizedHeaders["x-hub-signature-256"] ?? "";
    return Boolean(sig) && timingSafeCompareText(sig, `sha256=${expectedHex}`);
  }

  // Gitea는 X-Gitea-Signature(순수 hex) 또는 X-Hub-Signature-256(sha256=hex)을 전송한다.
  const giteaSig = normalizedHeaders["x-gitea-signature"] ?? "";
  if (giteaSig && timingSafeCompareText(giteaSig, expectedHex)) {
    return true;
  }
  const hubSig = normalizedHeaders["x-hub-signature-256"] ?? "";
  return Boolean(hubSig) && timingSafeCompareText(hubSig, `sha256=${expectedHex}`);
}

/**
 * GitHub · GitLab · Gitea 푸시 웹훅 본문에서 저장소 풀네임과 브랜치·커밋을 추출합니다.
 */
export function extractWebhookPushInfo(
  provider: GitProvider,
  payload: Record<string, unknown>,
): { repoFullName: string | null; ref: string | null; commitSha: string | null } {
  const ref = typeof payload.ref === "string" ? payload.ref : null;
  const commitSha =
    typeof payload.after === "string"
      ? payload.after
      : typeof payload.checkout_sha === "string"
        ? payload.checkout_sha
        : null;

  if (provider === "gitlab") {
    const project = payload.project as Record<string, unknown> | undefined;
    const pathWithNs =
      typeof project?.path_with_namespace === "string" ? project.path_with_namespace : null;
    return { repoFullName: pathWithNs, ref, commitSha };
  }

  const repository = payload.repository as Record<string, unknown> | undefined;
  const fullName =
    typeof repository?.full_name === "string" ? repository.full_name : null;
  return { repoFullName: fullName, ref, commitSha };
}
