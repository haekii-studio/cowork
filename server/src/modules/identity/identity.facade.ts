export type UserRole = "owner" | "admin" | "member";
export type ProjectVisibility = "public" | "private" | "internal";
export type PatScope =
  | "mcp:read"
  | "ontology:read"
  | "ontology:propose"
  | "ontology:write"
  | "catalog:read"
  | "catalog:write"
  | "projects:write";

export type OAuthScope =
  | "identity:read"
  | "notifications:write"
  | "files:read"
  | "files:write"
  | "ontology:read";

export const ALL_OAUTH_SCOPES: readonly OAuthScope[] = [
  "identity:read",
  "notifications:write",
  "files:read",
  "files:write",
  "ontology:read",
];

export interface AuthPrincipal {
  userId: string;
  email: string;
  displayName: string;
  role: UserRole;
  authType: "session" | "pat";
  sessionId?: string;
  patId?: string;
  scopes: ReadonlyArray<PatScope>;
  allowedProjectIds: ReadonlyArray<string> | null;
}

export interface OAuthAccessContext {
  tokenId: string;
  grantId: string;
  clientId: string;
  appSlug: string;
  userId: string;
  email: string;
  displayName: string;
  role: UserRole;
  groups: ReadonlyArray<string>;
  scopes: ReadonlyArray<OAuthScope>;
}

export interface ProvisionedOAuthClient {
  clientId: string;
  clientSecret: string;
  appSlug: string;
  allowedOrigins: string[];
  allowedScopes: OAuthScope[];
}

export interface UserSummary {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
}

export interface GroupSummary {
  id: string;
  slug: string;
  name: string;
  description: string;
}

export interface ProjectSummary {
  id: string;
  slug: string;
  name: string;
  repoSlug: string | null;
  ontologyProductKey: string | null;
  visibility: ProjectVisibility;
  isActive: boolean;
}

export interface ProjectAccessContext {
  project: ProjectSummary;
  guardMode: "project_query" | "marker_verified";
}

export interface OnboardedProjectResult {
  created: boolean;
  project: ProjectSummary;
  markerToken: string;
  mcpJson: Record<string, unknown>;
  markerJson: Record<string, unknown>;
}

export interface IdentityFacade {
  authenticatePat(rawToken: string): Promise<AuthPrincipal | null>;
  authenticateSessionToken(
    sessionToken: string,
    ipAddress?: string | null,
  ): Promise<AuthPrincipal | null>;
  verifyOAuthAccessToken(rawToken: string): Promise<OAuthAccessContext | null>;
  provisionOAuthClient(params: {
    appSlug: string;
    name: string;
    redirectUris: ReadonlyArray<string>;
    allowedOrigins: ReadonlyArray<string>;
    allowedScopes: ReadonlyArray<OAuthScope>;
  }): Promise<ProvisionedOAuthClient>;
  syncOAuthClient(params: {
    clientId: string;
    name: string;
    redirectUris: ReadonlyArray<string>;
    allowedOrigins: ReadonlyArray<string>;
    allowedScopes: ReadonlyArray<OAuthScope>;
    isActive: boolean;
  }): Promise<void>;
  listUserGroupIds(userId: string): Promise<string[]>;
  listUserGroupSlugs(userId: string): Promise<string[]>;
  listGroupMemberUserIds(groupIds: ReadonlyArray<string>): Promise<string[]>;
  resolveAuthorizedProject(params: {
    principal: AuthPrincipal;
    projectSlug: string;
    markerToken?: string;
    requireMarkerVerification: boolean;
  }): Promise<ProjectAccessContext>;
  ensureProjectForOnboarding(params: {
    principal: AuthPrincipal;
    slug: string;
    name: string;
    repoSlug?: string | null;
    visibility?: ProjectVisibility;
  }): Promise<OnboardedProjectResult>;
  findUsersByIds(ids: ReadonlyArray<string>): Promise<Map<string, UserSummary>>;
  listActiveUsers(): Promise<UserSummary[]>;
  findActiveUserById(userId: string): Promise<UserSummary | null>;
  listProjectsForPrincipal(principal: AuthPrincipal): Promise<ProjectSummary[]>;
}

export const IDENTITY_FACADE_TOKEN = Symbol("IDENTITY_FACADE");
