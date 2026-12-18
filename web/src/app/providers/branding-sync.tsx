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

export function BrandingHeadSync() {
  const branding = useWorkspaceBranding();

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

  return null;
}
