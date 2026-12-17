import type { PatScope, ProjectVisibility, UserRole } from "../identity.facade";

export interface UserView {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
}

export interface PatView {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: PatScope[];
  allowedProjectIds: string[] | null;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface IssuedPatView {
  token: PatView;
  rawToken: string;
}

export interface ProjectView {
  id: string;
  slug: string;
  name: string;
  repoSlug: string | null;
  ontologyProductKey: string | null;
  markerToken: string;
  visibility: ProjectVisibility;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSnippetsView {
  mcpJson: Record<string, unknown>;
  markerJson: {
    schemaVersion: 1;
    project: string;
    markerToken: string;
  };
}
