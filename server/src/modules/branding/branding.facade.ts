import type { AuthPrincipal } from "../identity";

export const BRANDING_FACADE_TOKEN = Symbol("BRANDING_FACADE_TOKEN");

export interface PublicBrandingView {
  hostId: string;
  serverVersion: string;
  name: string;
  tagline: string;
  themeColor: string;
  hasCustomLogo: boolean;
  logoVersion: number;
  logoUrl: string;
  faviconUrl: string;
  appleTouchIconUrl: string;
  icon192Url: string;
  icon512Url: string;
  updatedAt: string;
}

export interface BrandingFacade {
  getPublicBranding(): Promise<PublicBrandingView>;
  updateBranding(
    principal: AuthPrincipal,
    input: { name?: string; tagline?: string; themeColor?: string },
  ): Promise<PublicBrandingView>;
  renderSpaHtml(templateHtml: string): Promise<string>;
}
