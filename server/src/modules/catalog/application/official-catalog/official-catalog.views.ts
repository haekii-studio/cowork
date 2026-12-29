export type OfficialCatalogSubscriptionState = "disabled" | "idle" | "ok" | "error";

export interface OfficialCatalogStatusView {
  configured: boolean;
  url: string | null;
  lastStatus: OfficialCatalogSubscriptionState;
  lastCheckedAt: string | null;
  lastError: string | null;
  entryCount: number;
}

export interface OfficialCatalogSyncResultView {
  status: "disabled" | "ok" | "error";
  url: string | null;
  importedCount: number;
  skippedCount: number;
  warnings: string[];
  errorMessage: string | null;
}
