import type { OntologyDomainGroup, OntologyStatus } from "../ontology.facade";

export interface RevisionView {
  id: string;
  revisionNo: number;
  changeType: string;
  statusSnapshot: OntologyStatus;
  attributesSnapshot: Record<string, unknown>;
  diffSummary: string | null;
  reason: string | null;
  actorId: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
}

export interface GlobalRevisionView extends RevisionView {
  entityKey: string;
  entityTitle: string;
  domainGroup: OntologyDomainGroup;
  currentRevisionNo: number;
}

export interface OntologyStatsView {
  total: number;
  pinned: number;
  byStatus: Record<OntologyStatus, number>;
  byValidity: {
    active: number;
    scheduled: number;
    expired: number;
  };
  byNamespace: Record<string, number>;
}

export interface YamlImportView {
  created: number;
  updated: number;
  warnings: string[];
  entityKeys: string[];
}
