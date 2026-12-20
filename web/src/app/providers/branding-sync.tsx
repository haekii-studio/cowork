import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { brandingQueryOptions, DEFAULT_BRANDING } from "@/shared/api/den-api";
import type { PublicBrandingView } from "@/shared/api/types";

export function useWorkspaceBranding(): PublicBrandingView {
  const query = useQuery(brandingQueryOptions());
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

const BOOT_BRAND_STORAGE_KEY = "den:boot-brand:v1";

function persistBootBrand(branding: PublicBrandingView): void {
  try {
    const title = branding.tagline ? `${branding.name} — ${branding.tagline}` : branding.name;
    localStorage.setItem(
      BOOT_BRAND_STORAGE_KEY,
      JSON.stringify({
        hasCustomLogo: branding.hasCustomLogo,
        logoUrl: branding.logoUrl,
        themeColor: branding.themeColor,
        title,
      }),
    );
  } catch {
    // 저장소 접근 불가 환경에서는 무시합니다.
  }
}

export function BrandingHeadSync() {
  const brandingQuery = useQuery(brandingQueryOptions());
  const branding = brandingQuery.data ?? DEFAULT_BRANDING;
  const loadedBranding = brandingQuery.data;

  useEffect(() => {
    document.title = branding.tagline ? `${branding.name} — ${branding.tagline}` : branding.name;
    upsertHeadMeta("theme-color", branding.themeColor);
    upsertHeadMeta("apple-mobile-web-app-title", branding.name);
    upsertHeadLink("icon", {
      type: branding.hasCustomLogo ? "image/png" : "image/svg+xml",
      href: branding.faviconUrl,
    });
    upsertHeadLink("apple-touch-icon", {
      sizes: "180x180",
      href: branding.appleTouchIconUrl,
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
