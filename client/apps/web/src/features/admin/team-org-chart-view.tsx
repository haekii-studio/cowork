import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import type { PublicBrandingView, TeamView } from "@/shared/api/types";
import { UserAvatar } from "@/shared/ui/user-avatar";
import { Icon } from "@/shared/ui/icon";
import { resolveTeamColorStyle, resolveTeamExtras } from "./team-extras-adapter";

interface OrgNodeLayout {
  team: TeamView;
  x: number;
  y: number;
  centerX: number;
  childCount: number;
  children: OrgNodeLayout[];
}

interface OrgChartLayout {
  width: number;
  height: number;
  rootCenterX: number;
  rootTop: number;
  rootHeight: number;
  cardWidth: number;
  cardHeight: number;
  nodes: OrgNodeLayout[];
  edges: string[];
}

function computeOrgChartLayout(teams: readonly TeamView[], compact: boolean): OrgChartLayout {
  const cardWidth = compact ? 160 : 236;
  const cardHeight = compact ? 104 : 118;
  const hGap = compact ? 28 : 48;
  const vGap = compact ? 68 : 62;
  const rootTop = compact ? 52 : 68;
  const rootHeight = compact ? 36 : 40;
  const sidePad = compact ? 24 : 44;
  const bottomPad = compact ? 56 : 72;

  const byId = new Map<string, TeamView>();
  for (const t of teams) byId.set(t.id, t);

  const childrenMap = new Map<string | null, TeamView[]>();
  for (const t of teams) {
    const parentKey = t.parentId && byId.has(t.parentId) ? t.parentId : null;
    const list = childrenMap.get(parentKey) ?? [];
    list.push(t);
    childrenMap.set(parentKey, list);
  }
  for (const list of childrenMap.values()) {
    list.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, "ko"));
  }

  const widthCache = new Map<string, number>();
  const measureSubtree = (team: TeamView, seen = new Set<string>()): number => {
    if (seen.has(team.id)) return cardWidth;
    const cached = widthCache.get(team.id);
    if (cached !== undefined) return cached;
    const nextSeen = new Set(seen);
    nextSeen.add(team.id);
    const kids = childrenMap.get(team.id) ?? [];
    if (kids.length === 0) {
      widthCache.set(team.id, cardWidth);
      return cardWidth;
    }
    const totalKids =
      kids.reduce((sum, kid) => sum + measureSubtree(kid, nextSeen), 0) + hGap * (kids.length - 1);
    const width = Math.max(cardWidth, totalKids);
    widthCache.set(team.id, width);
    return width;
  };

  const roots = childrenMap.get(null) ?? [];
  const totalWidth =
    roots.length === 0
      ? cardWidth
      : roots.reduce((sum, r) => sum + measureSubtree(r), 0) + hGap * (roots.length - 1);

  const minStageWidth = compact ? 390 : 680;
  const width = Math.max(minStageWidth, totalWidth + sidePad * 2);
  const startX = (width - totalWidth) / 2;
  const firstRowTop = rootTop + rootHeight + vGap;

  const nodes: OrgNodeLayout[] = [];
  const edges: string[] = [];
  let maxBottom = firstRowTop;

  const buildEdge = (x1: number, y1: number, x2: number, y2: number): string => {
    if (Math.abs(x1 - x2) < 1) {
      return `M ${x1} ${y1} V ${y2}`;
    }
    const midY = y1 + (y2 - y1) / 2;
    const r = Math.min(8, Math.abs(x2 - x1) / 2, Math.abs(midY - y1), Math.abs(y2 - midY));
    const dir = x2 > x1 ? 1 : -1;
    return `M ${x1} ${y1} V ${midY - r} Q ${x1} ${midY} ${x1 + dir * r} ${midY} H ${x2 - dir * r} Q ${x2} ${midY} ${x2} ${midY + r} V ${y2}`;
  };

  const place = (
    team: TeamView,
    left: number,
    top: number,
    seen: Set<string>,
  ): OrgNodeLayout => {
    const subW = measureSubtree(team);
    const x = left + (subW - cardWidth) / 2;
    const centerX = x + cardWidth / 2;
    maxBottom = Math.max(maxBottom, top + cardHeight);

    const nextSeen = new Set(seen);
    nextSeen.add(team.id);
    const kids = (childrenMap.get(team.id) ?? []).filter((k) => !nextSeen.has(k.id));
    const placedKids: OrgNodeLayout[] = [];
    if (kids.length > 0) {
      const kidsTotalW =
        kids.reduce((sum, kid) => sum + measureSubtree(kid), 0) + hGap * (kids.length - 1);
      let cursor = left + (subW - kidsTotalW) / 2;
      const childTop = top + cardHeight + vGap;
      for (const kid of kids) {
        const kidNode = place(kid, cursor, childTop, nextSeen);
        placedKids.push(kidNode);
        edges.push(buildEdge(centerX, top + cardHeight, kidNode.centerX, childTop));
        cursor += measureSubtree(kid) + hGap;
      }
    }

    const node: OrgNodeLayout = {
      team,
      x,
      y: top,
      centerX,
      childCount: kids.length,
      children: placedKids,
    };
    nodes.push(node);
    return node;
  };

  const rootCenterX = width / 2;
  let cursor = startX;
  for (const r of roots) {
    const placed = place(r, cursor, firstRowTop, new Set());
    edges.push(buildEdge(rootCenterX, rootTop + rootHeight, placed.centerX, firstRowTop));
    cursor += measureSubtree(r) + hGap;
  }

  const minStageHeight = compact ? 520 : 540;
  return {
    width,
    height: Math.max(minStageHeight, maxBottom + bottomPad),
    rootCenterX,
    rootTop,
    rootHeight,
    cardWidth,
    cardHeight,
    nodes,
    edges,
  };
}

interface TeamOrgChartViewProps {
  teams: readonly TeamView[];
  branding: PublicBrandingView;
  isMobile: boolean;
  normalizedQuery: string;
  matchesSearch: (team: TeamView) => boolean;
}

/** 4-TO / 4-TOM 팀 조직도 캔버스 뷰입니다. */
export function TeamOrgChartView({
  teams,
  branding,
  isMobile,
  normalizedQuery,
  matchesSearch,
}: TeamOrgChartViewProps) {

  const [zoom, setZoom] = useState(100);
  const orgLayout = useMemo(() => computeOrgChartLayout(teams, isMobile), [teams, isMobile]);

  return (
    <div className="md:px-10 md:pb-12 flex-1 flex flex-col">
      <section
        aria-label="팀 조직도"
        className="fellow-dot-stage relative w-full overflow-auto md:rounded-box md:border md:border-surface/80 min-h-[calc(100dvh-118px)] md:min-h-[540px]"
      >
        <div
          className="relative mx-auto origin-top"
          style={{
            width: `${orgLayout.width}px`,
            height: `${orgLayout.height}px`,
            transform: `scale(${zoom / 100})`,
          }}
        >
          <svg
            width={orgLayout.width}
            height={orgLayout.height}
            viewBox={`0 0 ${orgLayout.width} ${orgLayout.height}`}
            fill="none"
            className="absolute inset-0 pointer-events-none"
            aria-hidden="true"
          >
            {orgLayout.edges.map((d, i) => (
              <path
                key={i}
                d={d}
                stroke="#D4D4D8"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            ))}
          </svg>

          {/* 최상단 워크스페이스 루트 알약 */}
          <div
            className="absolute -translate-x-1/2 px-3.5 md:px-4 rounded-full bg-surface border border-surface inline-flex items-center gap-1.5 md:gap-2"
            style={{
              left: `${orgLayout.rootCenterX}px`,
              top: `${orgLayout.rootTop}px`,
              height: `${orgLayout.rootHeight}px`,
            }}
          >
            <svg
              width={isMobile ? 14 : 16}
              height={isMobile ? 14 : 16}
              viewBox="0 0 24 24"
              fill="none"
              className="shrink-0"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="11" height="11" rx="3.5" fill="#14161B" />
              <rect
                x="10"
                y="10"
                width="11"
                height="11"
                rx="3.5"
                stroke="#14161B"
                strokeWidth="2"
                fill="#FFFFFF"
                fillOpacity="0.88"
              />
            </svg>
            <span className="text-[12.5px] md:text-[13.5px] font-semibold tracking-[-0.02em] text-normal whitespace-nowrap">
              {branding.name || "Fellow"}
            </span>
          </div>

          {/* 팀 카드 노드 */}
          {orgLayout.nodes.map((node) => {
            const { team, x, y, childCount } = node;
            const extras = resolveTeamExtras(team);
            const colorStyle = resolveTeamColorStyle(extras.colorHex);
            const dimmed = Boolean(normalizedQuery) && !matchesSearch(team);

            return (
              <Link
                key={team.id}
                to="/admin/teams/$teamId"
                params={{ teamId: team.publicId ?? team.id }}
                className={`absolute rounded-[12px] bg-surface border border-surface hover:border-neutral-normal p-3 md:p-4 flex flex-col gap-2 md:gap-3 transition-all no-underline ${
                  dimmed ? "opacity-35" : ""
                }`}
                style={{
                  left: `${x}px`,
                  top: `${y}px`,
                  width: `${orgLayout.cardWidth}px`,
                }}
              >
                {isMobile ? (
                  <>
                    <div className="flex items-center gap-1.5 min-w-0">
                      {extras.icon ? (
                        <Icon
                          name={extras.icon}
                          size={15}
                          style={{ color: colorStyle.solid }}
                        />
                      ) : (
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: colorStyle.solid }}
                          aria-hidden="true"
                        />
                      )}
                      <span className="text-[13.5px] font-semibold text-normal truncate">
                        {team.name}
                      </span>
                    </div>
                    <div className="flex">
                      <span
                        className="inline-flex items-center h-[20px] px-1.5 rounded-selector text-[10.5px] font-medium truncate"
                        style={{ backgroundColor: colorStyle.bg, color: colorStyle.fg }}
                      >
                        @{team.slug}
                      </span>
                    </div>
                    <div className="pt-1 flex items-center justify-between border-t border-surface/60">
                      <span className="text-[11px] text-quiet truncate">
                        {team.leadUser?.displayName ?? "미지정"}
                      </span>
                      <span className="text-[11px] text-quiet tabular-nums">
                        {team.memberCount}명
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {extras.icon ? (
                          <Icon
                            name={extras.icon}
                            size={16}
                            style={{ color: colorStyle.solid }}
                          />
                        ) : (
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: colorStyle.solid }}
                            aria-hidden="true"
                          />
                        )}
                        <span className="text-[14.5px] font-semibold text-normal truncate">
                          {team.name}
                        </span>
                      </div>
                      <span
                        className="inline-flex items-center h-[22px] px-2 rounded-selector text-[11.5px] leading-4 font-medium shrink-0"
                        style={{ backgroundColor: colorStyle.bg, color: colorStyle.fg }}
                      >
                        @{team.slug}
                      </span>
                    </div>
                    <div className="h-px bg-surface/70" />
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {team.leadUser ? (
                          <>
                            <UserAvatar
                              seed={team.leadUser.email || team.leadUser.id}
                              member={team.leadUser.avatarMember}
                              avatarStyle={team.leadUser.avatarStyle}
                              bgColor={team.leadUser.avatarBgColor}
                              avatarUrl={team.leadUser.avatarUrl}
                              dominantColor={team.leadUser.avatarDominantColor}
                              size={20}
                            />
                            <span className="text-[12px] text-quiet truncate">
                              {team.leadUser.displayName}
                            </span>
                          </>
                        ) : (
                          <span className="text-[12px] text-quiet">미지정</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {team.members.length > 0 ? (
                          <div className="flex items-center -space-x-1">
                            {team.members.slice(0, 2).map((m) => (
                              <UserAvatar
                                key={m.userId}
                                seed={m.email || m.userId}
                                member={m.avatarMember}
                                avatarStyle={m.avatarStyle}
                                bgColor={m.avatarBgColor}
                                avatarUrl={m.avatarUrl}
                                dominantColor={m.avatarDominantColor}
                                size={24}
                                className="ring-2 ring-[var(--hkui-sys-color-surface-default)] rounded-full"
                              />
                            ))}
                          </div>
                        ) : null}
                        <span className="text-[11.5px] text-quiet tabular-nums">
                          {team.memberCount}
                        </span>
                      </div>
                    </div>
                  </>
                )}

                {childCount > 0 ? (
                  <span className="absolute left-1/2 -bottom-[10px] md:-bottom-[11px] -translate-x-1/2 h-5 md:h-[22px] px-1.5 md:px-2 rounded-full bg-surface-lowered border border-surface text-[10px] md:text-[11px] font-medium text-quiet inline-flex items-center justify-center tabular-nums">
                    {childCount}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>

        {/* 우하단 플랫 줌 컨트롤 */}
        <div className="sticky float-right right-4 bottom-4 mr-4 mb-4 h-8 px-1 rounded-full bg-surface border border-surface inline-flex items-center gap-0.5">
          <button
            type="button"
            aria-label="축소"
            disabled={zoom <= 60}
            onClick={() => setZoom((z) => Math.max(60, z - 10))}
            className="w-6 h-6 rounded-full inline-flex items-center justify-center text-quiet hover:text-normal hover:bg-surface-hover active:bg-surface-active disabled:opacity-40 text-[14px] leading-none"
          >
            -
          </button>
          <span className="px-1.5 text-[11px] text-quiet tabular-nums">{zoom}%</span>
          <button
            type="button"
            aria-label="확대"
            disabled={zoom >= 140}
            onClick={() => setZoom((z) => Math.min(140, z + 10))}
            className="w-6 h-6 rounded-full inline-flex items-center justify-center text-quiet hover:text-normal hover:bg-surface-hover active:bg-surface-active disabled:opacity-40 text-[14px] leading-none"
          >
            +
          </button>
        </div>
      </section>
    </div>
  );
}
