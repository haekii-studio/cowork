import crypto from "node:crypto";
import { FellowCliError } from "../core/errors.js";
import {
  getDefaultTokenBackend,
  isTokenExpired,
  resolveToken,
  saveToken,
  type TokenRecord,
  type TokenStoreBackend,
} from "./keychain.js";
import { normalizeServerUrl } from "./profiles.js";

export const DEFAULT_OAUTH_SCOPES = [
  "identity:read",
  "ontology:read",
  "ontology:propose",
  "ontology:write",
  "catalog:read",
  "catalog:write",
  "projects:write",
] as const;

export const DEFAULT_OAUTH_SCOPE_STRING = DEFAULT_OAUTH_SCOPES.join(" ");

export interface OAuthMetadata {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  revocation_endpoint?: string;
  registration_endpoint?: string;
  scopes_supported?: string[];
}

export interface OAuthDynamicClient {
  client_id: string;
  client_secret?: string;
  client_name: string;
  redirect_uris: string[];
  grant_types: string[];
  response_types: string[];
  token_endpoint_auth_method: "none" | "client_secret_post" | "client_secret_basic";
  scope: string;
}

export interface OAuthTokenResponse {
  token_type: string;
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  iss?: string;
}

export interface AuthMeResponse {
  id: string;
  email: string;
  displayName: string;
  title?: string;
  role?: string;
  permissions?: string[];
}

export interface ProjectViewDto {
  id: string;
  slug: string;
  name: string;
  repoSlug?: string | null;
  ontologyProductKey?: string | null;
  visibility: "public" | "private" | "internal";
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateProjectRequestDto {
  slug: string;
  name: string;
  repoSlug?: string | null;
  ontologyProductKey?: string | null;
  visibility?: "public" | "private" | "internal";
}

export interface PinnedKnowledgeIndexItem {
  entityKey: string;
  namespace: string;
  domainGroup: string;
  title: string;
  summary: string;
  status: string;
}

export interface PinnedKnowledgeSummary {
  asOf: string;
  markdown: string;
  items: PinnedKnowledgeIndexItem[];
  totalPinnedCount: number;
  truncated: boolean;
}

export interface OntologyEntitySummary {
  id: string;
  entityKey: string;
  namespace: string;
  domainGroup: string;
  title: string;
  summary: string;
  status: string;
  pinned: boolean;
  validFrom: string | null;
  validTo: string | null;
  currentRevisionNo: number;
  sourceChannel: string;
  updatedAt?: string;
}

export interface OntologyRelationEdge {
  id?: string;
  relationType: string;
  relationLabel?: string;
  direction?: "outgoing" | "incoming";
  entityKey: string;
  title: string;
  domainGroup: string;
}

export interface OntologyEntityDetail extends OntologyEntitySummary {
  attributes: Record<string, unknown>;
  outgoingRelations: OntologyRelationEdge[];
  incomingRelations: OntologyRelationEdge[];
  createdAt: string;
}

export interface CursorSlice<T> {
  items: T[];
  nextCursor: string | null;
}

export interface ImpactNode {
  entityKey: string;
  title: string;
  domainGroup: string;
  status: string;
  depth: number;
  viaRelationType: string;
  relationLabel: string;
}

export interface ImpactReport {
  rootEntityKey: string;
  rootTitle: string;
  directEntities: ImpactNode[];
  transitiveEntities: ImpactNode[];
  impactedAssets: Array<Record<string, unknown>>;
}

export interface CreateProposalDto {
  entityKey: string;
  domainGroup: string;
  kind: "create" | "update" | "supersede";
  afterPatch: Record<string, unknown>;
  reason: string;
}

export interface KnowledgeProposalView {
  id: string;
  entityKey: string;
  domainGroup: string;
  kind: "create" | "update" | "supersede";
  status: "pending" | "approved" | "rejected";
  afterPatch: Record<string, unknown>;
  reason: string;
  sourceChannel: string;
  createdAt: string;
}

export interface CatalogItemSummaryDto {
  id: string;
  itemType: "guide" | "skill" | "mcp" | "bundle" | "app";
  slug: string;
  canonicalKey: string;
  title: string;
  description: string;
  visibility: "public" | "org_private";
  origin: "local" | "synced";
  audience: string;
  runtime: string;
  status: string;
  version: string;
  tags: string[];
  updatedAt: string;
}

export interface CatalogItemDetailDto extends CatalogItemSummaryDto {
  spec: Record<string, unknown>;
  contentBody: string | null;
  files: Array<{
    relPath: string;
    contentHash: string;
    blobSha256: string | null;
    mimeType: string;
    sizeBytes: number;
    isBinary: boolean;
    executable: boolean;
    lineCount: number;
    downloadUrl: string;
    updatedAt: string;
  }>;
  createdAt: string;
}

export interface PulledContextFileDto {
  path: string;
  content?: string;
  contentBase64?: string;
  downloadUrl?: string;
  sha256: string;
  mimeType: string;
  sizeBytes: number;
  isBinary: boolean;
  executable: boolean;
}

export interface PulledContextItemDto {
  canonicalKey: string;
  itemType: "guide" | "skill";
  deliveryHint?: "skill" | "agents_routed";
  slug: string;
  title: string;
  description: string;
  version: string;
  targetPath: string;
  baseHash: string;
  files: PulledContextFileDto[];
}

export interface PullContextResponseDto {
  projectSlug: string;
  items: PulledContextItemDto[];
  agentsManagedBlock: string;
  lockFilePath: string;
  lockEntries: Record<
    string,
    {
      delivery: "guide" | "skill";
      deliveryHint?: "skill" | "agents_routed";
      targetPath: string;
      version: string;
      baseHash: string;
      mode: "tracked" | "frozen";
      syncedAt: string;
    }
  >;
  migrationWarnings?: string[];
}

export interface RecommendContextResponseDto {
  recommendations: Array<{
    canonicalKey: string;
    itemType: string;
    runtime: string;
    slug: string;
    title: string;
    description: string;
    version: string;
    targetPath: string;
    tags: string[];
    reason: string;
    score: number;
  }>;
}

export interface DriftCheckItemRequestDto {
  canonicalKey: string;
  version: string;
  baseHash: string;
  observedHash?: string | null;
  mode?: "tracked" | "frozen";
  targetPath?: string;
}

export interface DriftCheckResponseDto {
  checkedAt: string;
  summary: {
    up_to_date: number;
    outdated: number;
    drifted: number;
    frozen: number;
  };
  items: Array<{
    canonicalKey: string;
    itemType: string;
    title: string;
    targetPath: string;
    status: "up_to_date" | "outdated" | "drifted" | "frozen";
    mode: "tracked" | "frozen";
    frozenReason: string | null;
    lockedVersion: string;
    latestVersion: string;
    baseHash: string;
    observedHash: string | null;
    latestHash: string | null;
    changelog: string | null;
    suggestedActions: string[];
    migrationWarning?: string | null;
    migratedTargetPath?: string | null;
  }>;
}

export interface FreezeContextResponseDto {
  canonicalKey: string;
  mode: "tracked" | "frozen";
  frozenReason: string | null;
  driftStatus: "up_to_date" | "outdated" | "drifted" | "frozen";
}

export interface PublishRevisionRequestDto {
  version: string;
  changelog: string;
  title?: string;
  description?: string;
  visibility?: "public" | "org_private";
  audience?: "dev" | "ops" | "docs" | "all";
  runtime?: "workspace" | "assistant" | "universal";
  tags?: string[];
  spec?: Record<string, unknown>;
  contentBody?: string | null;
  files?: Array<{
    relPath: string;
    content?: string;
    contentBase64?: string;
    mimeType?: string;
    isBinary?: boolean;
    executable?: boolean;
  }>;
  status?: "verified" | "inferred" | "needs-review";
}

export interface CatalogRevisionViewDto {
  id: string;
  catalogItemId: string;
  revisionNo: number;
  version: string;
  contentHash: string;
  contentBody: string | null;
  files: Array<Record<string, unknown>>;
  changelog: string;
  createdBy: string | null;
  createdAt: string;
}

export interface CreateCatalogProposalRequestDto {
  canonicalKey: string;
  sourceProjectId?: string | null;
  baseVersion: string;
  proposedContentBody?: string | null;
  proposedFiles?: Array<{
    relPath: string;
    content?: string;
    contentBase64?: string;
    mimeType?: string;
    isBinary?: boolean;
    executable?: boolean;
  }>;
  summary: string;
}

export interface CreatedCatalogProposalDto {
  id: string;
  canonicalKey: string;
  baseVersion: string;
  summary: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
}

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
}

export class FellowHttpError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "FellowHttpError";
    this.status = status;
    this.code = code;
  }
}

/**
 * 오류 메시지에 우연히 토큰 원문이 포함되더라도 반드시 가립니다.
 */
function redactSecrets(text: string, secrets: ReadonlyArray<string | undefined>): string {
  let sanitized = text;
  for (const secret of secrets) {
    if (secret && secret.length >= 6) {
      sanitized = sanitized.replaceAll(secret, "[REDACTED]");
    }
  }
  return sanitized;
}

async function parseErrorResponse(
  response: Response,
  secrets: ReadonlyArray<string | undefined> = [],
): Promise<FellowHttpError> {
  let message = `HTTP ${response.status} ${response.statusText}`;
  let code: string | undefined;
  try {
    const text = await response.text();
    if (text) {
      try {
        const json = JSON.parse(text) as Record<string, unknown>;
        const errCode = typeof json.code === "string" ? json.code : undefined;
        const errMsg =
          typeof json.message === "string"
            ? json.message
            : typeof json.error_description === "string"
              ? json.error_description
              : typeof json.error === "string"
                ? json.error
                : undefined;
        code = errCode;
        if (errMsg) {
          message = errMsg;
        }
      } catch {
        message = text.slice(0, 300);
      }
    }
  } catch {
    // 응답 본문 읽기 실패 시 기본 HTTP 상태 메시지 사용
  }
  return new FellowHttpError(response.status, redactSecrets(message, secrets), code);
}

export function generatePkcePair(): PkcePair {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier, "ascii").digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function buildAuthorizeUrl(params: {
  authorizationEndpoint: string;
  clientId: string;
  redirectUri: string;
  scope: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL(params.authorizationEndpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("scope", params.scope);
  url.searchParams.set("state", params.state);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export function tokenResponseToRecord(response: OAuthTokenResponse): TokenRecord {
  const expiresAt =
    typeof response.expires_in === "number" && Number.isFinite(response.expires_in)
      ? new Date(Date.now() + response.expires_in * 1000).toISOString()
      : undefined;
  return {
    accessToken: response.access_token,
    refreshToken: response.refresh_token,
    expiresAt,
    authType: "oauth",
    scope: response.scope,
  };
}

export async function discoverOAuthMetadata(
  serverUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<OAuthMetadata> {
  const base = normalizeServerUrl(serverUrl);
  const res = await fetchImpl(`${base}/.well-known/oauth-authorization-server`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  return (await res.json()) as OAuthMetadata;
}

export async function registerOAuthClient(params: {
  registrationEndpoint: string;
  redirectUri: string;
  scope?: string;
  fetchImpl?: typeof fetch;
}): Promise<OAuthDynamicClient> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const res = await fetchImpl(params.registrationEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_name: "fellow-cli",
      redirect_uris: [params.redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: params.scope ?? DEFAULT_OAUTH_SCOPE_STRING,
    }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  return (await res.json()) as OAuthDynamicClient;
}

export async function exchangeAuthorizationCode(params: {
  tokenEndpoint: string;
  clientId: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
  fetchImpl?: typeof fetch;
}): Promise<OAuthTokenResponse> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const res = await fetchImpl(params.tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      grant_type: "authorization_code",
      client_id: params.clientId,
      code: params.code,
      code_verifier: params.codeVerifier,
      redirect_uri: params.redirectUri,
    }),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, [params.code, params.codeVerifier]);
  }
  return (await res.json()) as OAuthTokenResponse;
}

export async function refreshOAuthToken(params: {
  tokenEndpoint: string;
  clientId?: string;
  refreshToken: string;
  fetchImpl?: typeof fetch;
}): Promise<OAuthTokenResponse> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const body: Record<string, string> = {
    grant_type: "refresh_token",
    refresh_token: params.refreshToken,
  };
  if (params.clientId) {
    body.client_id = params.clientId;
  }
  const res = await fetchImpl(params.tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, [params.refreshToken]);
  }
  return (await res.json()) as OAuthTokenResponse;
}

export async function revokeOAuthToken(params: {
  revocationEndpoint: string;
  token: string;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const res = await fetchImpl(params.revocationEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: params.token }),
  });
  if (!res.ok && res.status !== 204) {
    throw await parseErrorResponse(res, [params.token]);
  }
}

export async function verifyBearerTokenMe(params: {
  serverUrl: string;
  accessToken: string;
  fetchImpl?: typeof fetch;
}): Promise<AuthMeResponse> {
  const base = normalizeServerUrl(params.serverUrl);
  const fetchImpl = params.fetchImpl ?? fetch;
  const res = await fetchImpl(`${base}/api/v1/auth/me`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, [params.accessToken]);
  }
  return (await res.json()) as AuthMeResponse;
}

export interface FellowHttpClientOptions {
  serverUrl: string;
  profileName: string;
  clientId?: string;
  fetchImpl?: typeof fetch;
  tokenBackend?: TokenStoreBackend;
}

export interface SearchEntitiesParams {
  q?: string;
  namespace?: string;
  domainGroup?: string;
  cursor?: string;
  size?: number;
}

export class FellowHttpClient {
  private readonly baseUrl: string;
  private readonly profileName: string;
  private readonly clientId?: string;
  private readonly fetchImpl: typeof fetch;
  private readonly tokenBackend: TokenStoreBackend;

  constructor(options: FellowHttpClientOptions) {
    this.baseUrl = normalizeServerUrl(options.serverUrl);
    this.profileName = options.profileName;
    this.clientId = options.clientId;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.tokenBackend = options.tokenBackend ?? getDefaultTokenBackend();
  }

  private async tryRefresh(current: TokenRecord): Promise<TokenRecord | null> {
    if (!current.refreshToken) {
      return null;
    }
    let tokenEndpoint = `${this.baseUrl}/oauth/token`;
    try {
      const metadata = await discoverOAuthMetadata(this.baseUrl, this.fetchImpl);
      if (metadata.token_endpoint) {
        tokenEndpoint = metadata.token_endpoint;
      }
    } catch {
      // 메타데이터 엔드포인트 실패 시 기본 /oauth/token 경로로 폴백
    }

    const refreshed = await refreshOAuthToken({
      tokenEndpoint,
      clientId: this.clientId,
      refreshToken: current.refreshToken,
      fetchImpl: this.fetchImpl,
    });
    const nextRecord: TokenRecord = {
      ...tokenResponseToRecord(refreshed),
      refreshToken: refreshed.refresh_token ?? current.refreshToken,
    };
    await saveToken(this.profileName, nextRecord, this.tokenBackend);
    return nextRecord;
  }

  private async requestWithAuth(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    apiPath: string,
    options: { body?: unknown; accept?: string } = {},
  ): Promise<{ response: Response; knownSecrets: Array<string | undefined> }> {
    const resolved = await resolveToken(this.profileName, this.tokenBackend);
    if (!resolved) {
      throw new FellowCliError(
        "E_AUTH_REQUIRED",
        `프로필 '${this.profileName}' 의 인증 토큰이 없습니다.`,
        {
          hint: "'fellow login' 을 먼저 실행하거나 FELLOW_TOKEN 환경변수를 설정하세요.",
        },
      );
    }

    let tokenRecord = resolved.record;
    if (
      resolved.source === "keychain" &&
      tokenRecord.authType === "oauth" &&
      tokenRecord.refreshToken &&
      isTokenExpired(tokenRecord)
    ) {
      const refreshed = await this.tryRefresh(tokenRecord);
      if (refreshed) {
        tokenRecord = refreshed;
      }
    }

    const perform = async (accessToken: string): Promise<Response> => {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${accessToken}`,
        Accept: options.accept ?? "application/json",
      };
      const init: RequestInit = { method, headers };
      if (options.body !== undefined) {
        headers["Content-Type"] = "application/json";
        init.body = JSON.stringify(options.body);
      }
      const targetUrl = apiPath.startsWith("http://") || apiPath.startsWith("https://")
        ? apiPath
        : `${this.baseUrl}${apiPath.startsWith("/") ? apiPath : `/${apiPath}`}`;
      return this.fetchImpl(targetUrl, init);
    };

    let response = await perform(tokenRecord.accessToken);
    const knownSecrets: Array<string | undefined> = [
      tokenRecord.accessToken,
      tokenRecord.refreshToken,
    ];

    if (
      response.status === 401 &&
      resolved.source === "keychain" &&
      tokenRecord.refreshToken
    ) {
      const refreshed = await this.tryRefresh(tokenRecord);
      if (refreshed) {
        tokenRecord = refreshed;
        knownSecrets.push(refreshed.accessToken, refreshed.refreshToken);
        response = await perform(refreshed.accessToken);
      }
    }

    return { response, knownSecrets };
  }

  private async requestJson<T>(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    apiPath: string,
    body?: unknown,
  ): Promise<T> {
    const { response, knownSecrets } = await this.requestWithAuth(method, apiPath, {
      body,
      accept: "application/json",
    });
    if (!response.ok) {
      throw await parseErrorResponse(response, knownSecrets);
    }
    return (await response.json()) as T;
  }

  private async requestRaw(
    method: "GET" | "POST",
    apiPath: string,
  ): Promise<Buffer> {
    const { response, knownSecrets } = await this.requestWithAuth(method, apiPath, {
      accept: "*/*",
    });
    if (!response.ok) {
      throw await parseErrorResponse(response, knownSecrets);
    }
    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  getMe(): Promise<AuthMeResponse> {
    return this.requestJson<AuthMeResponse>("GET", "/api/v1/auth/me");
  }

  getPinnedSummary(): Promise<PinnedKnowledgeSummary> {
    return this.requestJson<PinnedKnowledgeSummary>("GET", "/api/v1/ontology/pinned-summary");
  }

  searchEntities(params: SearchEntitiesParams = {}): Promise<CursorSlice<OntologyEntitySummary>> {
    const query = new URLSearchParams();
    if (params.q) query.set("q", params.q);
    if (params.namespace) query.set("namespace", params.namespace);
    if (params.domainGroup) query.set("domainGroup", params.domainGroup);
    if (params.cursor) query.set("cursor", params.cursor);
    if (typeof params.size === "number") query.set("size", String(params.size));
    const qs = query.toString();
    return this.requestJson<CursorSlice<OntologyEntitySummary>>(
      "GET",
      `/api/v1/ontology/entities${qs ? `?${qs}` : ""}`,
    );
  }

  getEntity(entityKey: string): Promise<OntologyEntityDetail> {
    return this.requestJson<OntologyEntityDetail>(
      "GET",
      `/api/v1/ontology/entities/${encodeURIComponent(entityKey)}`,
    );
  }

  getEntityImpact(entityKey: string, maxDepth?: number): Promise<ImpactReport> {
    const qs = typeof maxDepth === "number" ? `?maxDepth=${maxDepth}` : "";
    return this.requestJson<ImpactReport>(
      "GET",
      `/api/v1/ontology/entities/${encodeURIComponent(entityKey)}/impact${qs}`,
    );
  }

  createProposal(dto: CreateProposalDto): Promise<KnowledgeProposalView> {
    const payload: CreateProposalDto = {
      entityKey: dto.entityKey,
      domainGroup: dto.domainGroup,
      kind: dto.kind,
      afterPatch: dto.afterPatch,
      reason: dto.reason,
    };
    return this.requestJson<KnowledgeProposalView>("POST", "/api/v1/ontology/proposals", payload);
  }

  searchCatalog(params: {
    q?: string;
    itemType?: string;
    project?: string;
    size?: number;
  } = {}): Promise<CursorSlice<CatalogItemSummaryDto>> {
    const query = new URLSearchParams();
    if (params.q) query.set("q", params.q);
    if (params.itemType) query.set("itemType", params.itemType);
    if (params.project) query.set("project", params.project);
    if (typeof params.size === "number") query.set("size", String(params.size));
    const qs = query.toString();
    return this.requestJson<CursorSlice<CatalogItemSummaryDto>>(
      "GET",
      `/api/v1/catalog/items${qs ? `?${qs}` : ""}`,
    );
  }

  getCatalogItem(itemType: string, slug: string): Promise<CatalogItemDetailDto> {
    return this.requestJson<CatalogItemDetailDto>(
      "GET",
      `/api/v1/catalog/items/${encodeURIComponent(itemType)}/${encodeURIComponent(slug)}`,
    );
  }

  downloadSkillFileRaw(downloadUrl: string): Promise<Buffer> {
    return this.requestRaw("GET", downloadUrl);
  }

  recommendContext(
    projectSlug: string,
    body: {
      stacks?: string[];
      files?: string[];
      keywords?: string[];
      existingKeys?: string[];
    },
  ): Promise<RecommendContextResponseDto> {
    return this.requestJson<RecommendContextResponseDto>(
      "POST",
      `/api/v1/catalog/projects/${encodeURIComponent(projectSlug)}/recommend`,
      body,
    );
  }

  pullContext(projectSlug: string, canonicalKeys: string[]): Promise<PullContextResponseDto> {
    return this.requestJson<PullContextResponseDto>(
      "POST",
      `/api/v1/catalog/projects/${encodeURIComponent(projectSlug)}/pull`,
      { canonicalKeys },
    );
  }

  checkDrift(
    projectSlug: string,
    items: DriftCheckItemRequestDto[],
  ): Promise<DriftCheckResponseDto> {
    return this.requestJson<DriftCheckResponseDto>(
      "POST",
      `/api/v1/catalog/projects/${encodeURIComponent(projectSlug)}/drift`,
      { items },
    );
  }

  freezeContext(
    projectSlug: string,
    body: { canonicalKey: string; reason?: string; unfreeze?: boolean },
  ): Promise<FreezeContextResponseDto> {
    return this.requestJson<FreezeContextResponseDto>(
      "POST",
      `/api/v1/catalog/projects/${encodeURIComponent(projectSlug)}/freeze`,
      body,
    );
  }

  publishRevision(
    itemType: string,
    slug: string,
    body: PublishRevisionRequestDto,
  ): Promise<CatalogRevisionViewDto> {
    return this.requestJson<CatalogRevisionViewDto>(
      "POST",
      `/api/v1/catalog/items/${encodeURIComponent(itemType)}/${encodeURIComponent(slug)}/revisions`,
      body,
    );
  }

  rollbackRevision(
    itemType: string,
    slug: string,
    revisionNo: string,
    body: { newVersion?: string; changelog?: string } = {},
  ): Promise<CatalogRevisionViewDto> {
    return this.requestJson<CatalogRevisionViewDto>(
      "POST",
      `/api/v1/catalog/items/${encodeURIComponent(itemType)}/${encodeURIComponent(slug)}/revisions/${encodeURIComponent(revisionNo)}/rollback`,
      body,
    );
  }

  createCatalogProposal(
    body: CreateCatalogProposalRequestDto,
  ): Promise<CreatedCatalogProposalDto> {
    return this.requestJson<CreatedCatalogProposalDto>("POST", "/api/v1/catalog/proposals", body);
  }

  getProject(slug: string): Promise<ProjectViewDto> {
    return this.requestJson<ProjectViewDto>("GET", `/api/v1/projects/${encodeURIComponent(slug)}`);
  }

  createProject(body: CreateProjectRequestDto): Promise<ProjectViewDto> {
    return this.requestJson<ProjectViewDto>("POST", "/api/v1/projects", body);
  }
}
