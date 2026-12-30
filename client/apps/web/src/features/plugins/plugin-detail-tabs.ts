import type { IconName } from "@/shared/ui/icon";
import type { PluginDetailWithBundle } from "./plugin-bundle-types";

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
  const packageSkills = plugin.skills ?? [];
  const hasOwnSkillDoc = Boolean(plugin.contentBody?.trim() || plugin.files.length > 0);
  const skillCount =
    typeof plugin.skillCount === "number"
      ? plugin.skillCount
      : packageSkills.length > 0
        ? packageSkills.length
        : hasOwnSkillDoc
          ? 1
          : 0;
  const mcpServerCount = plugin.mcpServers?.length ?? 0;
  const mcpToolCount =
    typeof plugin.mcpToolCount === "number"
      ? plugin.mcpToolCount
      : (plugin.mcpServers ?? []).reduce((sum, s) => sum + s.cachedToolCount, 0);

  const hasUi = Boolean(
    plugin.hasUi || plugin.capabilities.includes("ui") || plugin.launchUrl?.trim(),
  );
  const hasSkill = skillCount > 0 || hasOwnSkillDoc;
  const hasMcp = Boolean(
    mcpServerCount > 0 ||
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
  const agentConnectable =
    typeof plugin.agentConnectable === "boolean"
      ? plugin.agentConnectable
      : packageSkills.some((s) => s.runtime !== "workspace") ||
        mcpServerCount > 0 ||
        hasMcp ||
        (hasSkill && plugin.runtime !== "workspace");
  const connectedEnabledCount = (plugin.connectedAgents ?? []).filter(
    (agent) => agent.enabled,
  ).length;
  const hasAgents = agentConnectable;

  return {
    hasUi,
    hasSkill,
    hasMcp,
    hasAccount,
    hasPermissions,
    hasAgents,
    agentConnectable,
    skillCount,
    mcpServerCount,
    mcpToolCount,
    connectedEnabledCount,
  };
}

/**
 * 단일 패키지 플러그인(ADR-0017)의 기능에 따라 상세 화면 탭을 동적으로 구성합니다.
 * - 구 `구성품` 탭은 폐지하고 `스킬` 탭 안에서 모든 소속 스킬 폴더를 탐색합니다.
 * - 스킬이 0개면 `스킬` 탭을 숨깁니다.
 * - `agentConnectable === false`(화면 전용)면 `연결된 에이전트` 탭을 숨깁니다.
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

  if (flags.hasAccount) {
    tabs.push({ value: "account", label: "계정", icon: "user-id" });
  }
  if (flags.hasSkill) {
    tabs.push({
      value: "skill",
      label: "스킬",
      icon: "document",
      badgeCount:
        flags.skillCount > 1
          ? flags.skillCount
          : plugin.files.length > 0
            ? plugin.files.length + 1
            : undefined,
    });
  }
  if (flags.hasMcp) {
    tabs.push({
      value: "mcp",
      label: "MCP",
      icon: "plug",
      badgeCount: flags.mcpToolCount > 0 ? flags.mcpToolCount : undefined,
    });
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
  // 구 ?tab=components 딥링크는 스킬 탭(또는 개요)으로 자연스럽게 폴백합니다.
  if (requested === "components") {
    return tabs.some((tab) => tab.value === "skill") ? "skill" : "overview";
  }
  if (requested && tabs.some((tab) => tab.value === requested)) {
    return requested as PluginDetailTab;
  }
  return "overview";
}
