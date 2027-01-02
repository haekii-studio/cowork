import { scanSecretsInText } from "../../../../shared/domain/secret-scanner";
import { ALL_OAUTH_SCOPES, type OAuthScope } from "../../../identity";
import type {
  CatalogRuntime,
  PluginCategory,
  PluginSkillDeliveryHint,
} from "../../catalog.facade";
import type {
  AppAuthMode,
  AppBrowserPermission,
  AppCapability,
} from "../app/app-manifest";
import { SkillEligibilityPolicy } from "../item/skill-eligibility.policy";
import { coerceRuntime, parseSkillMarkdown } from "../item/skill-governance.policy";
import type {
  DiscoveredLogoFile,
  DiscoveredManifestFile,
  DiscoveredSkillAsset,
} from "./git-host.client.port";
import type { DetectedManifestEntry, PluginDiagnostic } from "./plugin-diagnostic";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VALID_CAPABILITIES = new Set<AppCapability>(["ui", "mcp", "a2ui", "skill"]);
const VALID_CATEGORIES = new Set<PluginCategory>(["dev", "collab", "general"]);
const VALID_BROWSER_PERMISSIONS = new Set<AppBrowserPermission>(["microphone"]);
const VALID_SCOPES = new Set<string>(ALL_OAUTH_SCOPES);
const TEXT_FILE_EXT_RE =
  /\.(md|txt|json|yaml|yml|toml|js|mjs|cjs|ts|tsx|py|sh|css|html|xml|csv|env|ini|cfg)$/i;
const AUTO_LOGO_CANDIDATES = [
  "logo.png",
  "logo.svg",
  "logo.webp",
  "logo.jpg",
  "logo.jpeg",
  "logo.gif",
] as const;

export type PluginLogoRef =
  | { kind: "external"; url: string }
  | { kind: "file"; path: string };

export interface ParsedPluginMcpServer {
  serverKey: string;
  title: string;
  transport: "http" | "sse";
  mcpUrl: string;
  headers: Record<string, string>;
}

export interface ParsedPluginSkill {
  slug: string;
  title: string;
  description: string;
  runtime: CatalogRuntime;
  requires: string[];
  deliveryHint: PluginSkillDeliveryHint;
  contentBody: string;
  sourcePath: string;
  files: Array<{
    relPath: string;
    buffer: Buffer;
    executable: boolean;
  }>;
}

export interface ParsedPluginBundleItem {
  slug: string;
  title: string;
  description: string;
  version: string;
  sourcePath: string;
  iconUrl: string | null;
  logoRef: PluginLogoRef | null;
  homepageUrl: string | null;
  tags: string[];
  category: PluginCategory;
  capabilities: AppCapability[];
  hasAppManifest: boolean;
  launchUrl: string | null;
  adminUrl: string | null;
  mcpUrl: string | null;
  allowedOrigins: string[];
  redirectUris: string[];
  authMode: AppAuthMode;
  requestedScopes: OAuthScope[];
  browserPermissions: AppBrowserPermission[];
  skills: ParsedPluginSkill[];
  mcpServers: ParsedPluginMcpServer[];
  diagnostics: PluginDiagnostic[];
  detectedManifests: DetectedManifestEntry[];
}

export interface RawRepoFileSnapshot {
  commitSha: string;
  repoFullName: string;
  defaultBranch: string;
  webUrl: string;
  marketplaceJson?: DiscoveredManifestFile | null;
  pluginJsonFiles?: ReadonlyArray<DiscoveredManifestFile>;
  mcpJsonFiles?: ReadonlyArray<DiscoveredManifestFile>;
  logoFiles?: ReadonlyArray<DiscoveredLogoFile>;
  skills: ReadonlyArray<DiscoveredSkillAsset>;
}

export interface ParsedPluginRepoBundle {
  plugins: ParsedPluginBundleItem[];
  detectedManifests: DetectedManifestEntry[];
  diagnostics: PluginDiagnostic[];
}

export interface PublicIndexEntry {
  slug: string;
  title: string;
  description: string;
  repoUrl: string;
  gitRef: string;
  path: string | null;
  version: string | null;
  category: PluginCategory;
  tags: string[];
  hasLaunchUrl: boolean;
  hasMcpUrl: boolean;
  hasOAuth: boolean;
}

export interface ParsedPublicIndexResult {
  entries: PublicIndexEntry[];
  diagnostics: PluginDiagnostic[];
}

function toSafeSlug(raw: string): string | null {
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  if (normalized.length < 2 || !SLUG_RE.test(normalized)) {
    return null;
  }
  return normalized;
}

function normalizeRelativePath(raw: unknown): { safe: string | null; error?: string } {
  if (typeof raw !== "string") return { safe: "." };
  const trimmed = raw.trim().replace(/\\/g, "/");
  if (!trimmed || trimmed === "." || trimmed === "./") return { safe: "." };
  if (trimmed.includes("\0")) {
    return { safe: null, error: "경로에 허용되지 않는 널 문자가 포함되어 있습니다." };
  }
  if (trimmed.startsWith("/") || /^[a-zA-Z]:/.test(trimmed)) {
    return { safe: null, error: "절대 경로는 허용되지 않습니다." };
  }
  const stripped = trimmed.replace(/^\.\//, "").replace(/\/+$/, "");
  const segments = stripped.split("/").filter(Boolean);
  if (segments.some((seg) => seg === ".." || seg === ".")) {
    return { safe: null, error: "상위 디렉터리(..) 경로 탈출은 허용되지 않습니다." };
  }
  return { safe: segments.length > 0 ? segments.join("/") : "." };
}

function joinPluginRelPath(baseDir: string, relRaw: string): { safe: string | null; error?: string } {
  const trimmed = relRaw.trim().replace(/\\/g, "/");
  if (!trimmed) return { safe: null, error: "빈 경로입니다." };
  if (trimmed.includes("\0")) {
    return { safe: null, error: "경로에 허용되지 않는 널 문자가 포함되어 있습니다." };
  }
  if (trimmed.startsWith("/") || /^[a-zA-Z]:/.test(trimmed)) {
    return { safe: null, error: "절대 경로는 허용되지 않습니다." };
  }

  const baseSegments = baseDir === "." ? [] : baseDir.split("/").filter(Boolean);
  const relSegments = trimmed.split("/").filter(Boolean);
  const stack = [...baseSegments];

  for (const seg of relSegments) {
    if (seg === ".") continue;
    if (seg === "..") {
      if (stack.length === 0) {
        return { safe: null, error: "저장소 루트 밖으로 벗어나는 경로(..)는 허용되지 않습니다." };
      }
      stack.pop();
      continue;
    }
    stack.push(seg);
  }

  if (stack.length === 0) {
    return { safe: "." };
  }
  return { safe: stack.join("/") };
}

function dirnamePosix(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/").replace(/^\.\//, "");
  const idx = normalized.lastIndexOf("/");
  if (idx === -1) return ".";
  return normalized.slice(0, idx) || ".";
}

function isWithinDir(filePath: string, baseDir: string): boolean {
  const normalized = filePath.replace(/\\/g, "/").replace(/^\.\//, "");
  if (baseDir === ".") return true;
  return normalized === baseDir || normalized.startsWith(`${baseDir}/`);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function parseJsonObject(
  raw: string,
  sourcePath: string,
  diagnostics: PluginDiagnostic[],
): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    const obj = asRecord(parsed);
    if (!obj) {
      diagnostics.push({
        severity: "error",
        code: "INVALID_JSON_OBJECT",
        message: "최상위 값이 JSON 객체여야 합니다.",
        path: sourcePath,
      });
      return null;
    }
    return obj;
  } catch {
    diagnostics.push({
      severity: "error",
      code: "INVALID_JSON",
      message: "JSON 문법이 올바르지 않습니다.",
      path: sourcePath,
    });
    return null;
  }
}

function parseOptionalHttpUrl(
  raw: unknown,
  field: string,
  sourcePath: string,
  diagnostics: PluginDiagnostic[],
): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "string") {
    diagnostics.push({
      severity: "warning",
      code: "INVALID_URL",
      message: `'${field}' 값이 문자열 URL이 아닙니다.`,
      path: sourcePath,
    });
    return null;
  }
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      diagnostics.push({
        severity: "warning",
        code: "INVALID_URL_PROTOCOL",
        message: `'${field}'는 http 또는 https URL만 허용됩니다.`,
        path: sourcePath,
      });
      return null;
    }
    if (parsed.username || parsed.password) {
      diagnostics.push({
        severity: "error",
        code: "URL_CREDENTIALS_FORBIDDEN",
        message: `'${field}' URL에 사용자명·비밀번호를 직접 포함할 수 없습니다.`,
        path: sourcePath,
      });
      return null;
    }
    return parsed.toString();
  } catch {
    diagnostics.push({
      severity: "warning",
      code: "INVALID_URL",
      message: `'${field}' URL 형식이 올바르지 않습니다.`,
      path: sourcePath,
    });
    return null;
  }
}

function extractSecretFindingsDiagnostic(text: string, filePath: string): PluginDiagnostic[] {
  const findings = scanSecretsInText(text);
  if (findings.length === 0) return [];
  const patternNames = [...new Set(findings.map((f) => f.patternName))];
  return patternNames.map((patternName) => ({
    severity: "error",
    code: "SECRET_DETECTED",
    message: `비밀키 패턴(${patternName})이 감지되어 반영이 차단되었습니다. 실제 비밀값 대신 환경변수 이름표를 사용하세요.`,
    path: filePath,
  }));
}

function isLikelyTextFile(relPath: string, buffer: Buffer): boolean {
  if (!TEXT_FILE_EXT_RE.test(relPath)) return false;
  const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0) return false;
  }
  return true;
}

function parseMcpServersObject(
  serversRaw: Record<string, unknown>,
  sourcePath: string,
  diagnostics: PluginDiagnostic[],
): ParsedPluginMcpServer[] {
  const servers: ParsedPluginMcpServer[] = [];
  for (const [rawKey, entryVal] of Object.entries(serversRaw)) {
    const entry = asRecord(entryVal);
    if (!entry) continue;
    const serverKey = rawKey
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64);
    if (!serverKey) continue;

    const declaredType = typeof entry.type === "string" ? entry.type.trim().toLowerCase() : "";
    const hasCommand = typeof entry.command === "string" && entry.command.trim().length > 0;
    const rawUrl =
      typeof entry.url === "string"
        ? entry.url.trim()
        : typeof entry.serverUrl === "string"
          ? entry.serverUrl.trim()
          : "";

    if (declaredType === "stdio" || (!rawUrl && hasCommand)) {
      diagnostics.push({
        severity: "info",
        code: "MCP_STDIO_IGNORED",
        message: `로컬 실행형(stdio) MCP 서버 '${rawKey}'는 원격 동기화에서 무시되었습니다. 로컬 에이전트 환경에서만 실행됩니다.`,
        path: sourcePath,
      });
      continue;
    }

    if (!rawUrl) {
      diagnostics.push({
        severity: "warning",
        code: "MCP_URL_MISSING",
        message: `원격 MCP 서버 '${rawKey}'에 url/serverUrl이 없어 건너뛰었습니다.`,
        path: sourcePath,
      });
      continue;
    }

    const parsedUrl = parseOptionalHttpUrl(
      rawUrl,
      `mcpServers.${rawKey}.url`,
      sourcePath,
      diagnostics,
    );
    if (!parsedUrl) continue;

    const transport: "http" | "sse" = declaredType === "sse" ? "sse" : "http";
    const headers: Record<string, string> = {};
    const rawHeaders = asRecord(entry.headers);
    if (rawHeaders) {
      for (const [hk, hv] of Object.entries(rawHeaders)) {
        if (typeof hv !== "string" || !hk.trim()) continue;
        const headerDiags = extractSecretFindingsDiagnostic(
          `${hk}: ${hv}`,
          `${sourcePath}#${rawKey}.headers.${hk}`,
        );
        if (headerDiags.length > 0) {
          diagnostics.push(...headerDiags);
          continue;
        }
        headers[hk.trim()] = hv;
      }
    }

    const title =
      typeof entry.title === "string" && entry.title.trim()
        ? entry.title.trim().slice(0, 120)
        : rawKey.trim().slice(0, 120);

    servers.push({ serverKey, title, transport, mcpUrl: parsedUrl, headers });
  }
  return servers;
}

function parseMcpJsonContent(
  rawJson: string,
  sourcePath: string,
  diagnostics: PluginDiagnostic[],
): ParsedPluginMcpServer[] {
  const obj = parseJsonObject(rawJson, sourcePath, diagnostics);
  if (!obj) return [];

  const serversRaw = asRecord(obj.mcpServers) ?? asRecord(obj.servers) ?? {};
  return parseMcpServersObject(serversRaw, sourcePath, diagnostics);
}

function parseSkillsForDirs(
  skills: ReadonlyArray<DiscoveredSkillAsset>,
  allowedDirs: ReadonlyArray<string>,
  diagnostics: PluginDiagnostic[],
): ParsedPluginSkill[] {
  const result: ParsedPluginSkill[] = [];
  const seen = new Set<string>();

  for (const skill of skills) {
    if (!allowedDirs.some((dir) => isWithinDir(skill.sourcePath, dir))) continue;
    const slug = toSafeSlug(skill.slug);
    if (!slug || seen.has(slug)) continue;

    const secretDiags = extractSecretFindingsDiagnostic(skill.rawSkillMd, skill.sourcePath);
    if (secretDiags.length > 0) {
      diagnostics.push(...secretDiags);
      continue;
    }

    let frontmatter: Record<string, unknown> = {};
    let body = skill.rawSkillMd.replace(/\r\n/g, "\n");
    try {
      const parsed = parseSkillMarkdown(skill.rawSkillMd);
      frontmatter = parsed.frontmatter;
      body = parsed.body;
    } catch {
      diagnostics.push({
        severity: "warning",
        code: "SKILL_FRONTMATTER_INVALID",
        message: "SKILL.md YAML 프론트매터를 해석하지 못해 본문만 사용했습니다.",
        path: skill.sourcePath,
      });
    }

    const runtime = coerceRuntime(frontmatter.runtime) ?? "universal";
    const title =
      typeof frontmatter.title === "string" && frontmatter.title.trim()
        ? frontmatter.title.trim().slice(0, 120)
        : typeof frontmatter.name === "string" && frontmatter.name.trim()
          ? frontmatter.name.trim().slice(0, 120)
          : slug;
    const description =
      typeof frontmatter.description === "string" && frontmatter.description.trim()
        ? frontmatter.description.trim().slice(0, 500)
        : `${title} 스킬`;
    const requires = SkillEligibilityPolicy.parseRequiresFromFrontmatter(
      skill.rawSkillMd,
      runtime,
      slug,
    );

    const safeFiles: ParsedPluginSkill["files"] = [];
    for (const file of skill.files) {
      const relCheck = normalizeRelativePath(file.relPath);
      if (!relCheck.safe || relCheck.safe === ".") {
        diagnostics.push({
          severity: "warning",
          code: "PATH_TRAVERSAL_BLOCKED",
          message: relCheck.error ?? "안전하지 않은 첨부 파일 경로가 차단되었습니다.",
          path: `${skill.sourcePath}:${file.relPath}`,
        });
        continue;
      }
      if (isLikelyTextFile(relCheck.safe, file.buffer)) {
        const fileDiags = extractSecretFindingsDiagnostic(
          file.buffer.toString("utf8"),
          `${dirnamePosix(skill.sourcePath)}/${relCheck.safe}`,
        );
        if (fileDiags.length > 0) {
          diagnostics.push(...fileDiags);
          continue;
        }
      }
      safeFiles.push({
        relPath: relCheck.safe,
        buffer: file.buffer,
        executable: file.executable,
      });
    }

    seen.add(slug);
    result.push({
      slug,
      title,
      description,
      runtime,
      requires,
      deliveryHint: "skill",
      contentBody: body,
      sourcePath: skill.sourcePath,
      files: safeFiles,
    });
  }

  return result;
}

function resolveLogoRef(params: {
  pluginDoc: Record<string, unknown>;
  baseDir: string;
  sourcePath: string;
  logoFiles: ReadonlyArray<DiscoveredLogoFile>;
  diagnostics: PluginDiagnostic[];
}): PluginLogoRef | null {
  const { pluginDoc, baseDir, sourcePath, logoFiles, diagnostics } = params;
  const rawLogo =
    typeof pluginDoc.logo === "string"
      ? pluginDoc.logo.trim()
      : typeof pluginDoc.icon === "string"
        ? pluginDoc.icon.trim()
        : typeof pluginDoc.iconUrl === "string"
          ? pluginDoc.iconUrl.trim()
          : "";

  if (rawLogo) {
    if (/^https?:\/\//i.test(rawLogo)) {
      const parsed = parseOptionalHttpUrl(rawLogo, "logo", sourcePath, diagnostics);
      return parsed ? { kind: "external", url: parsed } : null;
    }
    const resolved = joinPluginRelPath(baseDir, rawLogo);
    if (!resolved.safe || resolved.safe === ".") {
      diagnostics.push({
        severity: "warning",
        code: "PATH_TRAVERSAL_BLOCKED",
        message: resolved.error ?? "로고 경로가 저장소 범위를 벗어났습니다.",
        path: sourcePath,
      });
      return null;
    }
    return { kind: "file", path: resolved.safe };
  }

  // 명시적 logo 필드가 없으면 .fellow-plugin/ 또는 하위 호환 .cowork-plugin/logo.{png,svg,webp,jpg,jpeg,gif} 자동 감지
  const logoSet = new Set(logoFiles.map((f) => f.path.replace(/\\/g, "/")));
  const prefixes = [
    baseDir === "." ? ".fellow-plugin" : `${baseDir}/.fellow-plugin`,
    baseDir === "." ? ".cowork-plugin" : `${baseDir}/.cowork-plugin`,
  ];
  for (const prefix of prefixes) {
    for (const candidate of AUTO_LOGO_CANDIDATES) {
      const full = `${prefix}/${candidate}`;
      if (logoSet.has(full)) {
        return { kind: "file", path: full };
      }
    }
  }
  return null;
}

function resolveSkillDirs(params: {
  pluginDoc: Record<string, unknown>;
  baseDir: string;
  sourcePath: string;
  diagnostics: PluginDiagnostic[];
}): string[] {
  const { pluginDoc, baseDir, sourcePath, diagnostics } = params;
  const raw = pluginDoc.skills;
  if (raw === undefined || raw === null) {
    const skillsDir = baseDir === "." ? "skills" : `${baseDir}/skills`;
    const agentsDir = baseDir === "." ? ".agents/skills" : `${baseDir}/.agents/skills`;
    return [skillsDir, agentsDir];
  }

  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
  const dirs: string[] = [];
  for (const entry of list) {
    if (typeof entry !== "string" || !entry.trim()) continue;
    const joined = joinPluginRelPath(baseDir, entry);
    if (!joined.safe) {
      diagnostics.push({
        severity: "warning",
        code: "PATH_TRAVERSAL_BLOCKED",
        message: joined.error ?? "skills 경로가 저장소 범위를 벗어났습니다.",
        path: sourcePath,
      });
      continue;
    }
    dirs.push(joined.safe);
  }
  return dirs;
}

function buildSinglePluginFromManifest(params: {
  snapshot: RawRepoFileSnapshot;
  baseDir: string;
  manifestFile: DiscoveredManifestFile;
  fallbackSlug: string;
  marketplaceMeta?: Record<string, unknown>;
}): ParsedPluginBundleItem | null {
  const { snapshot, baseDir, manifestFile, fallbackSlug, marketplaceMeta } = params;
  const diagnostics: PluginDiagnostic[] = [];
  const detectedManifests: DetectedManifestEntry[] = [
    { kind: "plugin", path: manifestFile.path },
  ];

  const secretDiags = extractSecretFindingsDiagnostic(manifestFile.content, manifestFile.path);
  if (secretDiags.length > 0) {
    diagnostics.push(...secretDiags);
    return {
      slug: toSafeSlug(fallbackSlug) ?? "blocked-plugin",
      title: fallbackSlug,
      description: "비밀키 패턴이 감지되어 반영이 차단되었습니다.",
      version: "0.0.0",
      sourcePath: manifestFile.path,
      iconUrl: null,
      logoRef: null,
      homepageUrl: null,
      tags: [],
      category: "general",
      capabilities: [],
      hasAppManifest: false,
      launchUrl: null,
      adminUrl: null,
      mcpUrl: null,
      allowedOrigins: [],
      redirectUris: [],
      authMode: "none",
      requestedScopes: [],
      browserPermissions: [],
      skills: [],
      mcpServers: [],
      diagnostics,
      detectedManifests,
    };
  }

  const pluginDoc = parseJsonObject(manifestFile.content, manifestFile.path, diagnostics);
  if (!pluginDoc) {
    return null;
  }

  // 앱 UI · OAuth SSO 설정은 최상위 또는 app: { ... } 중첩 블록 모두 지원
  const appBlock = asRecord(pluginDoc.app) ?? {};
  const pickAppField = (key: string): unknown =>
    appBlock[key] !== undefined ? appBlock[key] : pluginDoc[key];

  const rawSlug =
    (typeof pluginDoc.slug === "string" && pluginDoc.slug) ||
    (typeof pluginDoc.name === "string" && pluginDoc.name) ||
    (typeof marketplaceMeta?.slug === "string" && marketplaceMeta.slug) ||
    (typeof marketplaceMeta?.name === "string" && marketplaceMeta.name) ||
    fallbackSlug;
  const slug = toSafeSlug(rawSlug) ?? toSafeSlug(fallbackSlug);
  if (!slug) {
    diagnostics.push({
      severity: "error",
      code: "INVALID_SLUG",
      message: `유효한 플러그인 slug를 결정할 수 없습니다 ('${rawSlug}').`,
      path: manifestFile.path,
    });
    return null;
  }

  const title =
    (typeof pluginDoc.title === "string" && pluginDoc.title.trim()) ||
    (typeof pluginDoc.displayName === "string" && pluginDoc.displayName.trim()) ||
    (typeof pluginDoc.name === "string" && pluginDoc.name.trim()) ||
    (typeof marketplaceMeta?.title === "string" && marketplaceMeta.title.trim()) ||
    (typeof marketplaceMeta?.name === "string" && marketplaceMeta.name.trim()) ||
    slug;

  const description =
    (typeof pluginDoc.description === "string" && pluginDoc.description.trim()) ||
    (typeof marketplaceMeta?.description === "string" && marketplaceMeta.description.trim()) ||
    `${title} 플러그인`;

  const version =
    (typeof pluginDoc.version === "string" && pluginDoc.version.trim()) ||
    (typeof marketplaceMeta?.version === "string" && marketplaceMeta.version.trim()) ||
    "0.1.0";

  const logoRef = resolveLogoRef({
    pluginDoc,
    baseDir,
    sourcePath: manifestFile.path,
    logoFiles: snapshot.logoFiles ?? [],
    diagnostics,
  });
  const externalIconUrl = logoRef?.kind === "external" ? logoRef.url : null;

  const homepageUrl =
    parseOptionalHttpUrl(
      pluginDoc.homepageUrl ?? pluginDoc.homepage ?? null,
      "homepageUrl",
      manifestFile.path,
      diagnostics,
    ) ?? (snapshot.webUrl || null);

  // MCP 해석: 인라인(mcp/mcpServers) + 명시 파일 경로 + 기본 <pluginRoot>/.mcp.json
  const mcpServers: ParsedPluginMcpServer[] = [];
  const seenServerKeys = new Set<string>();
  const pushMcpServers = (list: ReadonlyArray<ParsedPluginMcpServer>) => {
    for (const srv of list) {
      if (seenServerKeys.has(srv.serverKey)) continue;
      seenServerKeys.add(srv.serverKey);
      mcpServers.push(srv);
    }
  };

  const mcpFileMap = new Map(
    (snapshot.mcpJsonFiles ?? []).map((f) => [f.path.replace(/\\/g, "/"), f]),
  );

  const inlineMcp = pluginDoc.mcp ?? pluginDoc.mcpServers;
  if (typeof inlineMcp === "string" && inlineMcp.trim()) {
    const joined = joinPluginRelPath(baseDir, inlineMcp);
    if (!joined.safe) {
      diagnostics.push({
        severity: "warning",
        code: "PATH_TRAVERSAL_BLOCKED",
        message: joined.error ?? "MCP 설정 경로가 저장소 범위를 벗어났습니다.",
        path: manifestFile.path,
      });
    } else {
      const target = mcpFileMap.get(joined.safe);
      if (target) {
        detectedManifests.push({ kind: "mcp", path: target.path });
        pushMcpServers(parseMcpJsonContent(target.content, target.path, diagnostics));
      } else {
        diagnostics.push({
          severity: "warning",
          code: "MCP_FILE_NOT_FOUND",
          message: `지정한 MCP 설정 파일('${joined.safe}')을 찾지 못했습니다.`,
          path: manifestFile.path,
        });
      }
    }
  } else {
    const inlineObj = asRecord(inlineMcp);
    if (inlineObj) {
      const serversObj = asRecord(inlineObj.mcpServers) ?? asRecord(inlineObj.servers) ?? inlineObj;
      pushMcpServers(parseMcpServersObject(serversObj, manifestFile.path, diagnostics));
    }
    const defaultMcpPath = baseDir === "." ? ".mcp.json" : `${baseDir}/.mcp.json`;
    const defaultMcpFile = mcpFileMap.get(defaultMcpPath);
    if (defaultMcpFile) {
      detectedManifests.push({ kind: "mcp", path: defaultMcpFile.path });
      pushMcpServers(parseMcpJsonContent(defaultMcpFile.content, defaultMcpFile.path, diagnostics));
    }
  }

  // 스킬 해석
  const skillDirs = resolveSkillDirs({
    pluginDoc,
    baseDir,
    sourcePath: manifestFile.path,
    diagnostics,
  });
  const skills = parseSkillsForDirs(snapshot.skills, skillDirs, diagnostics);
  for (const sk of skills) {
    detectedManifests.push({ kind: "skill", path: sk.sourcePath, slug: sk.slug, title: sk.title });
  }

  // App UI & OAuth SSO
  const launchUrl = parseOptionalHttpUrl(
    pickAppField("launchUrl"),
    "launchUrl",
    manifestFile.path,
    diagnostics,
  );
  const adminUrl = parseOptionalHttpUrl(
    pickAppField("adminUrl"),
    "adminUrl",
    manifestFile.path,
    diagnostics,
  );
  const declaredMcpUrl = parseOptionalHttpUrl(
    pickAppField("mcpUrl"),
    "mcpUrl",
    manifestFile.path,
    diagnostics,
  );
  const mcpUrl = declaredMcpUrl ?? mcpServers[0]?.mcpUrl ?? null;

  if (declaredMcpUrl && !seenServerKeys.has("default")) {
    const transportRaw = pickAppField("transport");
    mcpServers.unshift({
      serverKey: "default",
      title: title.slice(0, 120),
      transport: transportRaw === "sse" ? "sse" : "http",
      mcpUrl: declaredMcpUrl,
      headers: {},
    });
  }

  const originSet = new Set<string>();
  for (const url of [launchUrl, adminUrl]) {
    if (!url) continue;
    try {
      originSet.add(new URL(url).origin);
    } catch {
      // 이미 검증된 URL이지만 방어적으로 무시합니다.
    }
  }
  const rawAllowedOrigins = pickAppField("allowedOrigins");
  if (Array.isArray(rawAllowedOrigins)) {
    for (const rawOrigin of rawAllowedOrigins) {
      const valid = parseOptionalHttpUrl(rawOrigin, "allowedOrigins", manifestFile.path, diagnostics);
      if (valid) originSet.add(new URL(valid).origin);
    }
  }

  const redirectUris: string[] = [];
  const rawRedirectUris = pickAppField("redirectUris");
  if (Array.isArray(rawRedirectUris)) {
    for (const rawUri of rawRedirectUris) {
      const valid = parseOptionalHttpUrl(rawUri, "redirectUris", manifestFile.path, diagnostics);
      if (valid) redirectUris.push(valid);
    }
  }

  const authMode: AppAuthMode = pickAppField("authMode") === "oauth" ? "oauth" : "none";
  const rawScopes = pickAppField("requestedScopes");
  const requestedScopes: OAuthScope[] =
    authMode === "oauth"
      ? Array.from(
          new Set(
            (Array.isArray(rawScopes) ? rawScopes : []).filter(
              (s): s is OAuthScope => typeof s === "string" && VALID_SCOPES.has(s),
            ),
          ),
        )
      : [];
  if (authMode === "oauth" && requestedScopes.length === 0) {
    requestedScopes.push("identity:read");
  }

  const rawBrowserPerms = pickAppField("browserPermissions");
  const browserPermissions = Array.from(
    new Set(
      (Array.isArray(rawBrowserPerms) ? rawBrowserPerms : []).filter(
        (p): p is AppBrowserPermission =>
          typeof p === "string" && VALID_BROWSER_PERMISSIONS.has(p as AppBrowserPermission),
      ),
    ),
  );

  const capSet = new Set<AppCapability>();
  const rawCaps = pickAppField("capabilities");
  if (Array.isArray(rawCaps)) {
    for (const c of rawCaps) {
      if (typeof c === "string" && VALID_CAPABILITIES.has(c as AppCapability)) {
        capSet.add(c as AppCapability);
      }
    }
  }
  if (launchUrl) capSet.add("ui");
  if (mcpUrl || mcpServers.length > 0) capSet.add("mcp");
  if (skills.length > 0) capSet.add("skill");

  const rawCategory =
    typeof pluginDoc.category === "string" ? pluginDoc.category.trim().toLowerCase() : "";
  const category: PluginCategory = VALID_CATEGORIES.has(rawCategory as PluginCategory)
    ? (rawCategory as PluginCategory)
    : launchUrl
      ? "collab"
      : skills.length > 0 || mcpServers.length > 0
        ? "dev"
        : "general";

  const tags = Array.from(
    new Set(
      [
        ...(Array.isArray(pluginDoc.tags) ? pluginDoc.tags : []),
        ...(Array.isArray(pluginDoc.keywords) ? pluginDoc.keywords : []),
      ]
        .filter((t): t is string => typeof t === "string")
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 20),
    ),
  );

  return {
    slug,
    title: title.slice(0, 120),
    description: description.slice(0, 500),
    version: version.slice(0, 40),
    sourcePath: manifestFile.path,
    iconUrl: externalIconUrl,
    logoRef,
    homepageUrl,
    tags,
    category,
    capabilities: Array.from(capSet),
    hasAppManifest: Boolean(launchUrl),
    launchUrl,
    adminUrl,
    mcpUrl,
    allowedOrigins: Array.from(originSet),
    redirectUris: Array.from(new Set(redirectUris)),
    authMode,
    requestedScopes,
    browserPermissions,
    skills,
    mcpServers,
    diagnostics,
    detectedManifests,
  };
}

/**
 * Fellow 전용 규격(`.fellow-plugin/marketplace.json`, `.fellow-plugin/plugin.json`)을 우선 파싱하고
 * 하위 호환으로 `.cowork-plugin/*`도 인식합니다. 다른 도구의 설정 파일(.claude-plugin/* 등)은 자동 인식하지 않습니다.
 */
export function parsePluginRepoBundle(snapshot: RawRepoFileSnapshot): ParsedPluginRepoBundle {
  const diagnostics: PluginDiagnostic[] = [];
  const detectedManifests: DetectedManifestEntry[] = [];
  const plugins: ParsedPluginBundleItem[] = [];

  const repoNameFallback = snapshot.repoFullName.split("/").pop() ?? snapshot.repoFullName;
  const pluginFileByPath = new Map(
    (snapshot.pluginJsonFiles ?? []).map((f) => [f.path.replace(/\\/g, "/"), f]),
  );

  if (snapshot.marketplaceJson) {
    detectedManifests.push({ kind: "marketplace", path: snapshot.marketplaceJson.path });
    const secretDiags = extractSecretFindingsDiagnostic(
      snapshot.marketplaceJson.content,
      snapshot.marketplaceJson.path,
    );
    if (secretDiags.length > 0) {
      diagnostics.push(...secretDiags);
      return { plugins: [], detectedManifests, diagnostics };
    }

    const doc = parseJsonObject(
      snapshot.marketplaceJson.content,
      snapshot.marketplaceJson.path,
      diagnostics,
    );
    const rawPlugins = Array.isArray(doc?.plugins) ? doc.plugins : [];

    for (const entry of rawPlugins) {
      const meta = asRecord(entry);
      if (!meta) continue;

      let rawSource: unknown = meta.source ?? ".";
      const sourceObj = asRecord(rawSource);
      if (sourceObj) {
        if (sourceObj.source === "local" && typeof sourceObj.path === "string") {
          rawSource = sourceObj.path;
        } else {
          diagnostics.push({
            severity: "warning",
            code: "MARKETPLACE_SOURCE_UNSUPPORTED",
            message: "로컬 번들 marketplace 항목은 문자열 경로 또는 { source: 'local', path } 형식이어야 합니다.",
            path: snapshot.marketplaceJson.path,
          });
          continue;
        }
      }

      const sourceCheck = normalizeRelativePath(rawSource);
      if (!sourceCheck.safe) {
        diagnostics.push({
          severity: "error",
          code: "PATH_TRAVERSAL_BLOCKED",
          message: sourceCheck.error ?? "marketplace.json source 경로가 차단되었습니다.",
          path: snapshot.marketplaceJson.path,
        });
        continue;
      }

      const manifestPath =
        sourceCheck.safe === "."
          ? ".fellow-plugin/plugin.json"
          : `${sourceCheck.safe}/.fellow-plugin/plugin.json`;
      const legacyManifestPath =
        sourceCheck.safe === "."
          ? ".cowork-plugin/plugin.json"
          : `${sourceCheck.safe}/.cowork-plugin/plugin.json`;
      const manifestFile =
        pluginFileByPath.get(manifestPath) ?? pluginFileByPath.get(legacyManifestPath);
      if (!manifestFile) {
        diagnostics.push({
          severity: "warning",
          code: "PLUGIN_MANIFEST_MISSING",
          message: `'${manifestPath}' 파일을 찾지 못해 항목을 건너뛰었습니다.`,
          path: snapshot.marketplaceJson.path,
        });
        continue;
      }

      const fallbackSlug =
        (typeof meta.slug === "string" && meta.slug.trim()) ||
        (typeof meta.name === "string" && meta.name.trim()) ||
        (sourceCheck.safe === "."
          ? repoNameFallback
          : sourceCheck.safe.split("/").pop() ?? repoNameFallback);

      const parsed = buildSinglePluginFromManifest({
        snapshot,
        baseDir: sourceCheck.safe,
        manifestFile,
        fallbackSlug,
        marketplaceMeta: meta,
      });
      if (parsed) {
        plugins.push(parsed);
        detectedManifests.push(...parsed.detectedManifests);
        diagnostics.push(...parsed.diagnostics);
      }
    }

    return { plugins, detectedManifests, diagnostics };
  }

  const rootManifest =
    pluginFileByPath.get(".fellow-plugin/plugin.json") ??
    pluginFileByPath.get(".cowork-plugin/plugin.json");
  if (!rootManifest) {
    diagnostics.push({
      severity: "warning",
      code: "NO_FELLOW_PLUGIN_MANIFEST",
      message:
        "저장소에 .fellow-plugin/plugin.json 또는 .fellow-plugin/marketplace.json(하위 호환 .cowork-plugin/*)이 없어 플러그인을 인식하지 않았습니다.",
    });
    return { plugins: [], detectedManifests: [], diagnostics };
  }

  const rootPlugin = buildSinglePluginFromManifest({
    snapshot,
    baseDir: ".",
    manifestFile: rootManifest,
    fallbackSlug: repoNameFallback,
  });
  if (rootPlugin) {
    plugins.push(rootPlugin);
    detectedManifests.push(...rootPlugin.detectedManifests);
    diagnostics.push(...rootPlugin.diagnostics);
  }

  return { plugins, detectedManifests, diagnostics };
}

function isLikelyPublicHttpUrl(raw: string): { ok: boolean; normalized?: string; reason?: string } {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return { ok: false, reason: "유효한 URL 형식이 아닙니다." };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, reason: "http 또는 https 프로토콜만 허용됩니다." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: "URL에 인증 정보를 포함할 수 없습니다." };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host === "169.254.169.254" ||
    host === "metadata.google.internal" ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host === "::1"
  ) {
    return { ok: false, reason: "사설망·로컬·메타데이터 호스트는 공개 인덱스에 허용되지 않습니다." };
  }
  return { ok: true, normalized: parsed.toString() };
}

/**
 * Git 기반 공개 인덱스 저장소(`.fellow-plugin/marketplace.json`, 하위 호환 `.cowork-plugin/marketplace.json`)를 파싱해
 * 공개 HTTP(S) 저장소 URL만 필터링해 반환합니다.
 */
export function parsePublicIndexManifest(
  rawJson: string,
  sourcePath: string,
): ParsedPublicIndexResult {
  const diagnostics: PluginDiagnostic[] = [];
  const secretDiags = extractSecretFindingsDiagnostic(rawJson, sourcePath);
  if (secretDiags.length > 0) {
    return { entries: [], diagnostics: secretDiags };
  }

  const doc = parseJsonObject(rawJson, sourcePath, diagnostics);
  if (!doc) return { entries: [], diagnostics };

  const rawList = Array.isArray(doc.plugins)
    ? doc.plugins
    : Array.isArray(doc.entries)
      ? doc.entries
      : [];

  const entries: PublicIndexEntry[] = [];
  const seen = new Set<string>();

  for (const item of rawList) {
    const rec = asRecord(item);
    if (!rec) continue;
    const rawSlug =
      (typeof rec.slug === "string" && rec.slug) ||
      (typeof rec.name === "string" && rec.name) ||
      "";
    const slug = toSafeSlug(rawSlug);
    if (!slug || seen.has(slug)) continue;

    const rawRepoUrl =
      (typeof rec.repoUrl === "string" && rec.repoUrl) ||
      (typeof rec.repository === "string" && rec.repository) ||
      (typeof rec.url === "string" && rec.url) ||
      (typeof rec.source === "string" && /^https?:\/\//i.test(rec.source) ? rec.source : "");

    if (!rawRepoUrl) {
      diagnostics.push({
        severity: "warning",
        code: "INDEX_REPO_URL_MISSING",
        message: `인덱스 항목 '${slug}'에 공개 repoUrl이 없어 건너뛰었습니다.`,
        path: sourcePath,
      });
      continue;
    }

    const urlCheck = isLikelyPublicHttpUrl(rawRepoUrl);
    if (!urlCheck.ok || !urlCheck.normalized) {
      diagnostics.push({
        severity: "warning",
        code: "INDEX_REPO_URL_BLOCKED",
        message: `인덱스 항목 '${slug}'의 repoUrl이 거부되었습니다: ${urlCheck.reason ?? "안전하지 않은 주소"}`,
        path: sourcePath,
      });
      continue;
    }

    const rawCategory =
      typeof rec.category === "string" ? rec.category.trim().toLowerCase() : "general";
    const category: PluginCategory = VALID_CATEGORIES.has(rawCategory as PluginCategory)
      ? (rawCategory as PluginCategory)
      : "general";

    const pathCheck =
      typeof rec.path === "string" && rec.path.trim()
        ? normalizeRelativePath(rec.path)
        : { safe: null };

    seen.add(slug);
    entries.push({
      slug,
      title:
        typeof rec.title === "string" && rec.title.trim()
          ? rec.title.trim().slice(0, 120)
          : typeof rec.name === "string" && rec.name.trim()
            ? rec.name.trim().slice(0, 120)
            : slug,
      description:
        typeof rec.description === "string" && rec.description.trim()
          ? rec.description.trim().slice(0, 500)
          : `${slug} 공개 플러그인`,
      repoUrl: urlCheck.normalized,
      gitRef:
        typeof rec.gitRef === "string" && rec.gitRef.trim()
          ? rec.gitRef.trim()
          : typeof rec.branch === "string" && rec.branch.trim()
            ? rec.branch.trim()
            : "main",
      path: pathCheck.safe && pathCheck.safe !== "." ? pathCheck.safe : null,
      version: typeof rec.version === "string" && rec.version.trim() ? rec.version.trim() : null,
      category,
      tags: Array.isArray(rec.tags)
        ? rec.tags
            .filter((t): t is string => typeof t === "string")
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean)
            .slice(0, 10)
        : [],
      hasLaunchUrl: Boolean(rec.launchUrl || rec.hasLaunchUrl),
      hasMcpUrl: Boolean(rec.mcpUrl || rec.hasMcpUrl),
      hasOAuth: rec.authMode === "oauth" || Boolean(rec.hasOAuth),
    });
  }

  return { entries, diagnostics };
}
