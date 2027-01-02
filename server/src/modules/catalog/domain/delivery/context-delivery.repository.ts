import type { CatalogItemRevision } from "./catalog-item-revision";
import type { CatalogProposal } from "./catalog-proposal";
import type { ProjectContextBinding } from "./project-context-binding";

export const CONTEXT_DELIVERY_REPOSITORY_TOKEN = Symbol("CONTEXT_DELIVERY_REPOSITORY");

export interface ContextDeliveryRepository {
  saveRevision(revision: CatalogItemRevision): Promise<void>;
  findRevision(catalogItemId: string, version: string): Promise<CatalogItemRevision | null>;
  findRevisionByNo(catalogItemId: string, revisionNo: number): Promise<CatalogItemRevision | null>;
  findRevisionNoByVersion(catalogItemId: string, version: string): Promise<number | null>;
  listRevisionVersions(catalogItemId: string): Promise<string[]>;
  findBinding(projectId: string, catalogItemId: string): Promise<ProjectContextBinding | null>;
  saveBinding(binding: ProjectContextBinding): Promise<void>;
  markTrackedBindingsOutdated(catalogItemId: string, latestVersion: string, now: Date): Promise<void>;
  saveProposal(proposal: CatalogProposal): Promise<void>;
  findProposalById(id: string): Promise<CatalogProposal | null>;
}
