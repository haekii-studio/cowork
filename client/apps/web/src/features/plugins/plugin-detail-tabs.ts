import type { PluginDetailView } from "@/shared/api/types";
import type { IconName } from "@/shared/ui/icon";

export type PluginDetailTab =
  | "overview"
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

export function resolvePluginCapabilitiesFlags(plugin: PluginDetailView) {
  const hasUi = Boolean(
    plugin.hasUi || plugin.capabilities.includes("ui") || plugin.launchUrl?.trim(),
  );
  const hasSkill = Boolean(
    plugin.hasSkill ||
      plugin.capabilities.includes("skill") ||
      plugin.itemType === "skill" ||
      plugin.itemType === "guide" ||
      plugin.contentBody?.trim() ||
      plugin.files.length > 0,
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
      plugin.allowedRoleIds.length > 0,
  );
  const connectedEnabledCount = (plugin.connectedAgents ?? []).filter(
    (agent) => agent.enabled,
  ).length;
  const hasAgents = plugin.itemType !== "bundle" || (plugin.connectedAgents?.length ?? 0) > 0;

  return {
    hasUi,
    hasSkill,
    hasMcp,
    hasAccount,
    hasPermissions,
    hasAgents,
    connectedEnabledCount,
  };
}

/**
 * 플러그인 기능(capability)에 따라 상세 화면 상단 탭 목록을 동적으로 구성합니다.
 * 지원하지 않는 탭은 목록에서 완전히 숨기고, 연결된 에이전트는 항상 독립 탭으로 유지합니다.
 */
export function buildPluginDetailTabs(
  plugin: PluginDetailView,
  options?: { agentCountOverride?: number },
): PluginDetailTabItem[] {
  const flags = resolvePluginCapabilitiesFlags(plugin);
  const agentCount = options?.agentCountOverride ?? flags.connectedEnabledCount;
  const tabs: PluginDetailTabItem[] = [
    { value: "overview", label: "개요", icon: "info" },
  ];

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
