import type { CatalogItemType, IneligibleSkillDetail } from "../../../catalog";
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
  agentCapabilities: string[];
  eligibleSkillCount: number;
  totalSkillCount: number;
  ineligibleSkills: IneligibleSkillDetail[];
}

export interface PluginAgentBindingsView {
  pluginSlug: string;
  canonicalKey: string;
  itemType: CatalogItemType;
  canManage: boolean;
  agentConnectable: boolean;
  hasSkill: boolean;
  hasMcp: boolean;
  agents: PluginAgentBindingView[];
}
