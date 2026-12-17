import type { OntologyStatus } from "../ontology.facade";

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

export interface OntologyStatsView {
  total: number;
  byStatus: Record<OntologyStatus, number>;
  byNamespace: Record<string, number>;
}

export interface YamlImportView {
  created: number;
  updated: number;
  warnings: string[];
  entityKeys: string[];
}
