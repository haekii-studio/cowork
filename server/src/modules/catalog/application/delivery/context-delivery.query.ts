import type {
  CatalogItemType,
  CatalogProposalStatus,
  CatalogRuntime,
  ContextBindingMode,
  ContextDriftStatus,
} from "../../catalog.facade";
import type { ContextRevisionFile } from "../../domain/delivery/context-delivery.policy";

export const CONTEXT_DELIVERY_QUERY_TOKEN = Symbol("CONTEXT_DELIVERY_QUERY");

export interface CatalogRevisionView {
  id: string;
  catalogItemId: string;
  revisionNo: number;
  version: string;
  contentHash: string;
  contentBody: string | null;
  files: ContextRevisionFile[];
  changelog: string;
  createdBy: string | null;
  createdAt: string;
}

export interface ProjectContextBindingView {
  id: string;
  projectId: string;
  catalogItemId: string;
  canonicalKey: string;
  itemType: CatalogItemType;
  slug: string;
  title: string;
  targetPath: string;
  lockedVersion: string;
  latestVersion: string;
  baseHash: string;
  lastObservedHash: string | null;
  mode: ContextBindingMode;
  frozenReason: string | null;
  driftStatus: ContextDriftStatus;
  lastSyncedAt: string;
  lastCheckedAt: string | null;
  updatedAt: string;
}

export interface CatalogProposalSummaryView {
  id: string;
  targetItemId: string;
  canonicalKey: string;
  itemType: CatalogItemType;
  slug: string;
  itemTitle: string;
  currentVersion: string;
  sourceProjectId: string | null;
  sourceProjectSlug: string | null;
  sourceProjectName: string | null;
  baseVersion: string;
  summary: string;
  status: CatalogProposalStatus;
  publishedVersion: string | null;
  reviewNote: string | null;
  proposedBy: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface CatalogProposalDetailView extends CatalogProposalSummaryView {
  currentContentBody: string | null;
  currentFiles: ContextRevisionFile[];
  proposedContentBody: string | null;
  proposedFiles: ContextRevisionFile[];
}

export interface DeliverableCatalogCandidate {
  id: string;
  itemType: CatalogItemType;
  runtime: CatalogRuntime;
  slug: string;
  canonicalKey: string;
  title: string;
  description: string;
  version: string;
  tier: "core" | "domain" | "product" | null;
  tags: string[];
  activation: Record<string, unknown>;
}

export interface ContextDeliveryQuery {
  listRevisions(catalogItemId: string): Promise<CatalogRevisionView[]>;
  findLatestRevision(catalogItemId: string): Promise<CatalogRevisionView | null>;
  listProjectBindings(projectId: string): Promise<ProjectContextBindingView[]>;
  listProposals(status?: CatalogProposalStatus): Promise<CatalogProposalSummaryView[]>;
  getProposalDetail(proposalId: string): Promise<CatalogProposalDetailView | null>;
  listDeliverableCandidates(): Promise<DeliverableCatalogCandidate[]>;
  listSkillFilesByItemId(catalogItemId: string): Promise<ContextRevisionFile[]>;
  listBundleMemberKeys(bundleItemId: string): Promise<string[]>;
}
