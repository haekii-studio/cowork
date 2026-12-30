import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { brandingQueryOptions, DEFAULT_BRANDING } from "@/shared/api/cowork-api";
import {
  getActiveHostRuntime,
  resolveHostAssetUrl,
} from "@/shared/api/host-connection";
import type { PublicBrandingView } from "@/shared/api/types";
import { setHostStorageItem } from "@/shared/lib/host-storage";
import { setBaseDocumentTitle } from "@/shared/platform/notification-adapter";
import { isDesktopRuntime } from "@/shared/platform/runtime";

export function useWorkspaceBranding(): PublicBrandingView {
  const desktop = isDesktopRuntime();
  const hasHost = !desktop || Boolean(getActiveHostRuntime().connectionId);
  const query = useQuery({
    ...brandingQueryOptions(),
    enabled: hasHost,
  });
  return query.data ?? DEFAULT_BRANDING;
}

function upsertHeadLink(rel: string, attrs: Record<string, string>): void {
  let link = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!link) {
    link = document.createElement("link");
    link.rel = rel;
    document.head.appendChild(link);
  }
  for (const [key, value] of Object.entries(attrs)) {
    link.setAttribute(key, value);
  }
}

function upsertHeadMeta(name: string, content: string): void {
  let meta = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = name;
    document.head.appendChild(meta);
  }
  meta.content = content;
}

const BOOT_BRAND_STORAGE_KEY = "cowork:boot-brand:v1";

function persistBootBrand(branding: PublicBrandingView): void {
  const desktop = isDesktopRuntime();
  const title = branding.tagline ? `${branding.name} · ${branding.tagline}` : branding.name;
  // 데스크톱 초기 부팅 시점에는 활성 호스트가 확정되기 전이므로 커스텀 상대 /api/ 로고 경로는 저장하지 않습니다.
  setHostStorageItem(
    BOOT_BRAND_STORAGE_KEY,
    JSON.stringify({
      hasCustomLogo: desktop ? false : branding.hasCustomLogo,
      logoUrl: desktop ? DEFAULT_BRANDING.logoUrl : branding.logoUrl,
      themeColor: branding.themeColor,
      title,
    }),
  );
}

export function BrandingHeadSync() {
  const desktop = isDesktopRuntime();
  const hasHost = !desktop || Boolean(getActiveHostRuntime().connectionId);
  const brandingQuery = useQuery({
    ...brandingQueryOptions(),
    enabled: hasHost,
  });
  const branding = brandingQuery.data ?? DEFAULT_BRANDING;
  const loadedBranding = brandingQuery.data;

  useEffect(() => {
    setBaseDocumentTitle(branding.tagline ? `${branding.name} · ${branding.tagline}` : branding.name);
    upsertHeadMeta("theme-color", branding.themeColor);
    upsertHeadMeta("apple-mobile-web-app-title", branding.name);
    upsertHeadLink("icon", {
      type: branding.hasCustomLogo ? "image/png" : "image/svg+xml",
      href: resolveHostAssetUrl(branding.faviconUrl),
    });
    upsertHeadLink("apple-touch-icon", {
      sizes: "180x180",
      href: resolveHostAssetUrl(branding.appleTouchIconUrl),
    });
  }, [
    branding.appleTouchIconUrl,
    branding.faviconUrl,
    branding.hasCustomLogo,
    branding.name,
    branding.tagline,
    branding.themeColor,
  ]);

  // 실제 서버 응답이 도착한 경우에만 부트 캐시를 갱신해 기본값으로 커스텀 로고가 덮이지 않게 합니다.
  useEffect(() => {
    if (loadedBranding) {
      persistBootBrand(loadedBranding);
    }
  }, [loadedBranding]);

  return null;
}
