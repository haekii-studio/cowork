import type { BrandingAssetSlot } from "../domain/workspace-branding";
import type { PublicBrandingView } from "./branding.views";

export const BRANDING_QUERY_TOKEN = Symbol("BRANDING_QUERY");

/**
 * 워크스페이스 브랜딩 읽기 전용 조회 포트입니다 (경량 CQRS).
 */
export interface BrandingQuery {
  findPublicBranding(fallbackNow: Date): Promise<PublicBrandingView>;
  findAssetFilename(slot: BrandingAssetSlot): Promise<string | null>;
}
