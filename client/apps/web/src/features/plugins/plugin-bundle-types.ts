import type {
  CatalogItemSummary,
  PluginDetailView,
  PluginSummaryView,
} from "@/shared/api/types";

export interface PluginBundleMemberView extends CatalogItemSummary {
  readonly hasSkillFiles?: boolean;
}

export interface PluginSummaryWithBundle extends PluginSummaryView {
  readonly memberCount?: number;
}

export interface PluginDetailWithBundle extends Omit<PluginDetailView, "bundleMembers"> {
  readonly memberCount?: number;
  readonly bundleMembers: readonly PluginBundleMemberView[];
}

export interface PartitionedBundleMembers {
  readonly guides: readonly PluginBundleMemberView[];
  readonly skills: readonly PluginBundleMemberView[];
  readonly others: readonly PluginBundleMemberView[];
}

export function resolveBundleMemberCount(
  plugin: PluginSummaryWithBundle | PluginDetailWithBundle,
): number {
  if (typeof plugin.memberCount === "number" && Number.isFinite(plugin.memberCount)) {
    return Math.max(0, plugin.memberCount);
  }
  if ("bundleMembers" in plugin && Array.isArray(plugin.bundleMembers)) {
    return plugin.bundleMembers.length;
  }
  return 0;
}

export function partitionBundleMembers(
  members: readonly PluginBundleMemberView[],
): PartitionedBundleMembers {
  const guides: PluginBundleMemberView[] = [];
  const skills: PluginBundleMemberView[] = [];
  const others: PluginBundleMemberView[] = [];

  for (const member of members) {
    if (member.itemType === "guide") {
      guides.push(member);
    } else if (member.itemType === "skill") {
      skills.push(member);
    } else {
      others.push(member);
    }
  }

  return { guides, skills, others };
}

export function formatBundleBreakdownLabel(members: readonly PluginBundleMemberView[]): string {
  const { guides, skills, others } = partitionBundleMembers(members);
  const parts: string[] = [];
  if (guides.length > 0) parts.push(`상시 규칙 ${guides.length}`);
  if (skills.length > 0) parts.push(`절차 스킬 ${skills.length}`);
  if (others.length > 0) parts.push(`기타 ${others.length}`);
  return parts.join(" · ");
}
