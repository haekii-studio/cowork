export type { PublicBrandingView } from "../branding.facade";

export interface WebAppManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose: string;
}

export interface WebAppManifestShortcut {
  name: string;
  short_name?: string;
  url: string;
  icons?: Array<{
    src: string;
    sizes: string;
    type: string;
  }>;
}

export interface WebAppManifestShareTarget {
  action: string;
  method: "GET" | "POST";
  enctype?: string;
  params: {
    title?: string;
    text?: string;
    url?: string;
    files?: Array<{
      name: string;
      accept: string[];
    }>;
  };
}

export interface WebAppManifestRelatedApplication {
  platform: "webapp";
  url: string;
}

export interface WebAppManifestView {
  id: string;
  name: string;
  short_name: string;
  description: string;
  theme_color: string;
  background_color: string;
  display: "standalone";
  start_url: string;
  scope: string;
  launch_handler: {
    client_mode: "focus-existing";
  };
  icons: WebAppManifestIcon[];
  shortcuts: WebAppManifestShortcut[];
  share_target: WebAppManifestShareTarget;
  related_applications?: WebAppManifestRelatedApplication[];
}
