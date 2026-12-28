import type { CatalogItemType } from "../../../catalog";

export interface BuilderPluginToolView {
  name: string;
  rawName: string;
  description: string;
  isWrite: boolean;
  inputJsonSchema: Record<string, unknown>;
  sampleArgs: Record<string, unknown>;
}

export interface BuilderPluginToolsView {
  pluginSlug: string;
  canonicalKey: string;
  itemType: CatalogItemType | "core";
  title: string;
  transport: "core" | "http" | "sse" | "none";
  endpointUrl: string | null;
  connected: boolean;
  canExecuteWrite: boolean;
  warnings: string[];
  tools: BuilderPluginToolView[];
}

export interface BuilderToolTestResultView {
  ok: boolean;
  statusCode: number;
  statusText: string;
  latencyMs: number;
  pluginSlug: string;
  toolName: string;
  isWrite: boolean;
  output: unknown;
  error: string | null;
  executedAt: string;
}
