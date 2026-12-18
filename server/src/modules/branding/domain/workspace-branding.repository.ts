import type { WorkspaceBranding } from "./workspace-branding";

export const WORKSPACE_BRANDING_REPOSITORY = Symbol("WORKSPACE_BRANDING_REPOSITORY");

export interface WorkspaceBrandingRepository {
  findDefault(): Promise<WorkspaceBranding | null>;
  save(branding: WorkspaceBranding): Promise<void>;
}
