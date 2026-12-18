export type { PublicBrandingView } from "../branding.facade";

export interface WebAppManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose: string;
}

export interface WebAppManifestView {
  name: string;
  short_name: string;
  description: string;
  theme_color: string;
  background_color: string;
  display: "standalone";
  start_url: string;
  scope: string;
  icons: WebAppManifestIcon[];
}
