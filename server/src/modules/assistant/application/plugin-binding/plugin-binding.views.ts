import type { CatalogItemType } from "../../../catalog";
import type { AssistantPermissionMode } from "../../assistant.facade";

export interface PluginAgentBindingView {
  agentId: string;
  name: string;
  handle: string | null;
  description: string;
  avatarShape: string;
  avatarColor: string;
  avatarStyle: "3d" | "2d" | "pixel";
  avatarUrl: string | null;
  avatarDominantColor: string | null;
  enabled: boolean;
  permissionMode: AssistantPermissionMode;
  updatedAt: string | null;
}

export interface PluginAgentBindingsView {
  pluginSlug: string;
  canonicalKey: string;
  itemType: CatalogItemType;
  canManage: boolean;
  agents: PluginAgentBindingView[];
}
