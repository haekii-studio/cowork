import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Badge, SegmentedControl } from "@haekii-studio/ui-react";
import { Icon } from "@/shared/ui/icon";
import {
  partitionBundleMembers,
  type PluginBundleMemberView,
} from "./plugin-bundle-types";
import { PluginIconTile } from "./plugin-icon-tile";
import { PLUGIN_ITEM_TYPE_LABELS } from "./plugin-meta";

type BundleMemberFilter = "all" | "guide" | "skill" | "other";

export interface PluginBundleMembersProps {
  readonly members: readonly PluginBundleMemberView[];
  readonly showFilter?: boolean;
  readonly heading?: string;
}

export function PluginBundleMembers({
  members,
  showFilter = false,
  heading,
}: PluginBundleMembersProps) {
  const [filter, setFilter] = useState<BundleMemberFilter>("all");
  const groups = useMemo(() => partitionBundleMembers(members), [members]);

  const filterOptions = useMemo(() => {
    const opts: Array<{ value: BundleMemberFilter; label: string }> = [
      { value: "all", label: `전체 ${members.length}` },
    ];
    if (groups.guides.length > 0) {
      opts.push({ value: "guide", label: `상시 규칙 ${groups.guides.length}` });
    }
    if (groups.skills.length > 0) {
      opts.push({ value: "skill", label: `절차 스킬 ${groups.skills.length}` });
    }
    if (groups.others.length > 0) {
      opts.push({ value: "other", label: `기타 ${groups.others.length}` });
    }
    return opts;
  }, [groups, members.length]);

  const activeFilter: BundleMemberFilter = filterOptions.some((o) => o.value === filter)
    ? filter
    : "all";

  const visibleSections = useMemo(() => {
    const allSections = [
      { key: "guide" as const, label: PLUGIN_ITEM_TYPE_LABELS.guide, items: groups.guides },
      { key: "skill" as const, label: PLUGIN_ITEM_TYPE_LABELS.skill, items: groups.skills },
      { key: "other" as const, label: "함께 연결된 항목", items: groups.others },
    ].filter((section) => section.items.length > 0);

    if (activeFilter === "all") return allSections;
    return allSections.filter((section) => section.key === activeFilter);
  }, [activeFilter, groups]);

  const showSectionHeaders = activeFilter === "all" && visibleSections.length > 1;

  if (members.length === 0) return null;

  return (
    <section className="flex flex-col gap-3" aria-label="포함된 구성품 목록">
      {heading || (showFilter && filterOptions.length > 2) ? (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {heading ? (
            <h2 className="text-[13px] font-semibold text-normal m-0">{heading}</h2>
          ) : null}
          {showFilter && filterOptions.length > 2 ? (
            <SegmentedControl
              label="구성품 유형 필터"
              size="s"
              fit="content"
              value={activeFilter}
              onValueChange={(value) => setFilter(value as BundleMemberFilter)}
              options={filterOptions}
            />
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col gap-4">
        {visibleSections.map((section) => (
          <div key={section.key} className="flex flex-col gap-1">
            {showSectionHeaders ? (
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-quiet">
                <span>{section.label}</span>
                <span className="tabular-nums">({section.items.length})</span>
              </div>
            ) : null}
            <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70">
              {section.items.map((member) => {
                const opensSkillTab = member.itemType === "skill" || member.itemType === "guide";
                return (
                  <Link
                    key={member.canonicalKey}
                    to="/plugins/$slug"
                    params={{ slug: member.slug }}
                    search={
                      opensSkillTab
                        ? { itemType: member.itemType, tab: "skill" }
                        : { itemType: member.itemType }
                    }
                    className="py-2.5 px-2 -mx-2 rounded-field flex items-center gap-3 hover:bg-surface-hover/60 transition-colors group min-w-0"
                  >
                    <PluginIconTile
                      slug={member.slug}
                      title={member.title}
                      itemType={member.itemType}
                      iconUrl={member.iconUrl}
                      tags={member.tags}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                        <p className="text-[13.5px] font-medium text-normal truncate group-hover:underline m-0">
                          {member.title}
                        </p>
                        <Badge color="neutral" variant="filled" size="xs" className="shrink-0 font-mono">
                          v{member.version}
                        </Badge>
                        {member.hasSkillFiles ? (
                          <Badge color="neutral" variant="outlined" size="xs" className="shrink-0">
                            참조 파일
                          </Badge>
                        ) : null}
                      </div>
                      <p className="text-[12px] text-quiet truncate m-0 mt-0.5">
                        {member.description}
                      </p>
                    </div>
                    <Icon
                      name="chevron-right"
                      size={15}
                      className="text-quiet shrink-0 group-hover:text-normal transition-colors"
                    />
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
