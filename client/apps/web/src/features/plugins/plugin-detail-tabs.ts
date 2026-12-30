import type { IconName } from "@/shared/ui/icon";
import {
  resolveBundleMemberCount,
  type PluginDetailWithBundle,
} from "./plugin-bundle-types";

export type PluginDetailTab =
  | "overview"
  | "components"
  | "account"
  | "skill"
  | "mcp"
  | "agents"
  | "permissions";

export interface PluginDetailTabItem {
  readonly value: PluginDetailTab;
  readonly label: string;
  readonly icon: IconName;
  readonly badgeCount?: number;
}

export function resolvePluginCapabilitiesFlags(plugin: PluginDetailWithBundle) {
  const hasOwnSkillDoc = Boolean(plugin.contentBody?.trim() || plugin.files.length > 0);
  const hasUi = Boolean(
    plugin.hasUi || plugin.capabilities.includes("ui") || plugin.launchUrl?.trim(),
  );
  // 번들의 실제 스킬·가이드는 구성품 목록에 있으므로 자체 문서가 없을 때 빈 스킬 탭을 숨깁니다.
  const hasSkill =
    plugin.itemType === "bundle"
      ? hasOwnSkillDoc
      : Boolean(
          plugin.hasSkill ||
            plugin.capabilities.includes("skill") ||
            plugin.itemType === "skill" ||
            plugin.itemType === "guide" ||
            hasOwnSkillDoc,
        );
  const hasMcp = Boolean(
    plugin.hasMcp ||
      plugin.capabilities.includes("mcp") ||
      plugin.itemType === "mcp" ||
      plugin.mcpUrl?.trim(),
  );
  const hasAccount = Boolean(
    plugin.hasAccount ||
      plugin.authMode === "oauth" ||
      plugin.oauthClientId ||
      plugin.requestedScopes.length > 0,
  );
  const hasPermissions = Boolean(
    plugin.hasPermissions ||
      plugin.requestedScopes.length > 0 ||
      (plugin.browserPermissions?.length ?? 0) > 0 ||
      plugin.allowedRoleIds.length > 0,
  );
  const connectedEnabledCount = (plugin.connectedAgents ?? []).filter(
    (agent) => agent.enabled,
  ).length;
  const hasAgents = plugin.itemType !== "bundle" || (plugin.connectedAgents?.length ?? 0) > 0;
  const bundleMemberCount =
    plugin.itemType === "bundle" ? resolveBundleMemberCount(plugin) : 0;
  const hasBundleMembers = bundleMemberCount > 0;

  return {
    hasUi,
    hasSkill,
    hasMcp,
    hasAccount,
    hasPermissions,
    hasAgents,
    hasBundleMembers,
    bundleMemberCount,
    connectedEnabledCount,
  };
}

/**
 * 플러그인 기능(capability)에 따라 상세 화면 상단 탭 목록을 동적으로 구성합니다.
 * 지원하지 않는 탭은 목록에서 완전히 숨기고, 연결된 에이전트는 항상 독립 탭으로 유지합니다.
 */
export function buildPluginDetailTabs(
  plugin: PluginDetailWithBundle,
  options?: { agentCountOverride?: number },
): PluginDetailTabItem[] {
  const flags = resolvePluginCapabilitiesFlags(plugin);
  const agentCount = options?.agentCountOverride ?? flags.connectedEnabledCount;
  const tabs: PluginDetailTabItem[] = [
    { value: "overview", label: "개요", icon: "info" },
  ];

  if (flags.hasBundleMembers) {
    tabs.push({
      value: "components",
      label: "구성품",
      icon: "layers",
      badgeCount: flags.bundleMemberCount,
    });
  }
  if (flags.hasAccount) {
    tabs.push({ value: "account", label: "계정", icon: "user-id" });
  }
  if (flags.hasSkill) {
    tabs.push({
      value: "skill",
      label: "스킬",
      icon: "document",
      badgeCount: plugin.files.length > 0 ? plugin.files.length + 1 : undefined,
    });
  }
  if (flags.hasMcp) {
    tabs.push({ value: "mcp", label: "MCP", icon: "plug" });
  }
  if (flags.hasAgents) {
    tabs.push({
      value: "agents",
      label: "연결된 에이전트",
      icon: "bot",
      badgeCount: agentCount > 0 ? agentCount : undefined,
    });
  }
  if (flags.hasPermissions) {
    tabs.push({ value: "permissions", label: "권한", icon: "shield-lock" });
  }

  return tabs;
}

export function resolveActivePluginTab(
  requested: string | undefined,
  tabs: readonly PluginDetailTabItem[],
): PluginDetailTab {
  if (requested && tabs.some((tab) => tab.value === requested)) {
    return requested as PluginDetailTab;
  }
  return "overview";
}
