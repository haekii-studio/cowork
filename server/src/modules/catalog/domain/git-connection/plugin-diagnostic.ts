export type PluginDiagnosticSeverity = "info" | "warning" | "error";

export interface PluginDiagnostic {
  severity: PluginDiagnosticSeverity;
  code: string;
  message: string;
  path?: string;
}

export type DetectedManifestKind =
  | "marketplace"
  | "plugin"
  | "fellow-plugin"
  | "fellow-app"
  | "cowork-plugin"
  | "cowork-app"
  | "coop-app"
  | "mcp"
  | "skill"
  | "index";

export interface DetectedManifestEntry {
  kind: DetectedManifestKind;
  path: string;
  slug?: string;
  title?: string;
}
