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

export interface AuthPrincipal {
  userId: string;
  email: string;
  displayName: string;
  role: UserRole;
  authType: "session" | "pat";
  patId?: string;
  scopes: ReadonlyArray<PatScope>;
  allowedProjectIds: ReadonlyArray<string> | null;
}

export interface UserSummary {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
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
  authenticateSessionToken(sessionToken: string): Promise<AuthPrincipal | null>;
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
  listProjectsForPrincipal(principal: AuthPrincipal): Promise<ProjectSummary[]>;
}

export const IDENTITY_FACADE_TOKEN = Symbol("IDENTITY_FACADE");
