import type { CatalogItemType } from "../../catalog.facade";
import type { AppAuthMode, AppCapability } from "../app/app-manifest";
import type { IncomingSkillFilePayload } from "../storage/skill-file-payload.policy";

export interface OfficialCatalogEntry {
  itemType: CatalogItemType;
  slug: string;
  title: string;
  description: string;
  version: string;
  tags: string[];
  iconUrl: string | null;
  homepageUrl: string | null;
  contentBody: string | null;
  files: IncomingSkillFilePayload[];
  spec: Record<string, unknown>;
  launchUrl?: string;
  adminUrl?: string | null;
  mcpUrl?: string | null;
  authMode?: AppAuthMode;
  capabilities?: AppCapability[];
}

export interface OfficialCatalogFetchResult {
  status: "disabled" | "ok" | "error";
  url: string | null;
  entries: OfficialCatalogEntry[];
  errorMessage: string | null;
}

/**
 * 별도 토큰 없이 공식 카탈로그 URL 1곳의 스냅샷 인덱스를 단방향 구독하는 포트입니다.
 */
export interface OfficialCatalogClientPort {
  fetchIndex(url: string | undefined | null): Promise<OfficialCatalogFetchResult>;
}

export const OFFICIAL_CATALOG_CLIENT_TOKEN = Symbol("OFFICIAL_CATALOG_CLIENT");
