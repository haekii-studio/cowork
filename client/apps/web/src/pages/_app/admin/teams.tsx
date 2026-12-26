import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Spinner, useToast } from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useCoworkTheme } from "@/app/providers/theme-store";
import { AdminTeamCreateModal } from "@/features/admin/admin-team-create-modal";
import {
  TEAM_QUICK_TEMPLATES,
  buildTeamTreeRows,
  resolveTeamColorStyle,
  resolveTeamExtras,
  type TeamQuickTemplate,
  type TeamTreeRow,
} from "@/features/admin/team-extras-adapter";
import { DEFAULT_BRANDING, coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type { TeamView } from "@/shared/api/types";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { DestructiveConfirmDialog } from "@/shared/ui/destructive-confirm-dialog";
import { Icon } from "@/shared/ui/icon";

type TeamsViewMode = "list" | "org";

export const Route = createFileRoute("/_app/admin/teams")({
  validateSearch: (search: Record<string, unknown>): { view?: TeamsViewMode } => ({
    view: search.view === "org" ? "org" : undefined,
  }),
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.teams,
        queryFn: () => coworkApi.teams.list(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.users,
        queryFn: () => coworkApi.auth.listUsers(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.branding,
        queryFn: () => coworkApi.branding.get(),
      }),
    ]),
  component: AdminTeamsPage,
});

interface DragHandleProps {
  className?: string;
}

function DragHandleDots({ className = "" }: DragHandleProps) {
  return (
    <span
      title="드래그해 순서 변경"
      aria-hidden="true"
      className={`inline-flex items-center justify-center shrink-0 text-[#C8C8D0] group-hover:text-quiet cursor-grab active:cursor-grabbing transition-colors ${className}`}
    >
      <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor">
        <circle cx="2.5" cy="2.5" r="1.1" />
        <circle cx="7.5" cy="2.5" r="1.1" />
        <circle cx="2.5" cy="7" r="1.1" />
        <circle cx="7.5" cy="7" r="1.1" />
        <circle cx="2.5" cy="11.5" r="1.1" />
        <circle cx="7.5" cy="11.5" r="1.1" />
      </svg>
    </span>
  );
}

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

/**
 * 4-T / 4-TM / 4-TO / 4-TOM / 4-T0 / 4-T0M / 4-TX / 4-TXM. 관리자 · 워크스페이스 · 팀 (/admin/teams).
 * - 수동 순서 정렬 기준(컬럼 정렬 화살표 미표시) + 모든 행 좌측 6점 드래그 핸들.
 * - 하위 팀은 1.25px 헤어라인 원호 SVG ㄴ 트리 커넥터로 표현.
 * - 문서(브라우저 끝) 스크롤 사용: 내부 overflow-y-auto 없음.
 */
function AdminTeamsPage() {
  const { view: searchView } = Route.useSearch();
  const viewMode: TeamsViewMode = searchView === "org" ? "org" : "list";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const isMobile = useIsMobile();
  const { crew } = useCoworkTheme();

  const teamsQuery = useQuery({
    queryKey: coworkQueryKeys.teams,
    queryFn: () => coworkApi.teams.list(),
  });
  const usersQuery = useQuery({
    queryKey: coworkQueryKeys.users,
    queryFn: () => coworkApi.auth.listUsers(),
  });
  const brandingQuery = useQuery({
    queryKey: coworkQueryKeys.branding,
    queryFn: () => coworkApi.branding.get(),
  });

  const teams = useMemo(() => teamsQuery.data?.items ?? [], [teamsQuery.data?.items]);
  const users = useMemo(() => usersQuery.data ?? [], [usersQuery.data]);
  const branding = brandingQuery.data ?? DEFAULT_BRANDING;

  const [searchText, setSearchText] = useState("");
  const debouncedSearch = useDebouncedValue(searchText, 120);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());

  const [createOpen, setCreateOpen] = useState(false);
  const [createParentId, setCreateParentId] = useState<string | null>(null);
  const [createPreset, setCreatePreset] = useState<TeamQuickTemplate | null>(null);

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TeamTreeRow | null>(null);

  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);

  const menuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenuId) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest("[data-team-menu-root]")) return;
      setOpenMenuId(null);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [openMenuId]);

  const allTreeRows = useMemo(() => buildTeamTreeRows(teams), [teams]);
  const teamById = useMemo(() => {
    const map = new Map<string, TeamView>();
    for (const t of teams) map.set(t.id, t);
    return map;
  }, [teams]);

  const normalizedQuery = debouncedSearch.trim().toLowerCase();

  const matchesSearch = (team: TeamView): boolean => {
    if (!normalizedQuery) return true;
    if (team.name.toLowerCase().includes(normalizedQuery)) return true;
    if (team.slug.toLowerCase().includes(normalizedQuery)) return true;
    if (team.description.toLowerCase().includes(normalizedQuery)) return true;
    if (team.leadUser?.displayName.toLowerCase().includes(normalizedQuery)) return true;
    return team.members.some((m) => m.displayName.toLowerCase().includes(normalizedQuery));
  };

  const visibleListRows: TeamTreeRow[] = (() => {
    if (normalizedQuery) {
      return allTreeRows.filter(({ team }) => matchesSearch(team));
    }
    const hiddenByCollapse = new Set<string>();
    const result: TeamTreeRow[] = [];
    for (const row of allTreeRows) {
      if (row.team.parentId && hiddenByCollapse.has(row.team.parentId)) {
        hiddenByCollapse.add(row.team.id);
        continue;
      }
      result.push(row);
      if (collapsedIds.has(row.team.id)) {
        hiddenByCollapse.add(row.team.id);
      }
    }
    return result;
  })();

  const orgLayout = useMemo(() => computeOrgChartLayout(teams, isMobile), [teams, isMobile]);

  const reorderMutation = useMutation({
    mutationFn: async (updates: Array<{ id: string; position: number }>) => {
      await Promise.all(
        updates.map((u) => coworkApi.teams.update(u.id, { position: u.position })),
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.teams });
      toast.show({ title: "팀 순서를 변경했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "순서 변경에 실패했어요.",
        color: "danger",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => coworkApi.teams.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.teams });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.users });
      toast.show({ title: "팀을 삭제했어요.", color: "success" });
      setDeleteTarget(null);
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "팀 삭제에 실패했어요.",
        color: "danger",
      });
    },
  });

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openCreateModal = (opts?: { parentId?: string | null; preset?: TeamQuickTemplate | null }) => {
    setCreateParentId(opts?.parentId ?? null);
    setCreatePreset(opts?.preset ?? null);
    setCreateOpen(true);
  };

  const handleSiblingDrop = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    const source = teamById.get(sourceId);
    const target = teamById.get(targetId);
    if (!source || !target) return;
    const sourceParent = source.parentId && teamById.has(source.parentId) ? source.parentId : null;
    const targetParent = target.parentId && teamById.has(target.parentId) ? target.parentId : null;
    if (sourceParent !== targetParent) {
      toast.show({ title: "같은 계층의 팀끼리만 순서를 바꿀 수 있어요.", color: "warning" });
      return;
    }

    const siblings = teams
      .filter((t) => {
        const p = t.parentId && teamById.has(t.parentId) ? t.parentId : null;
        return p === sourceParent;
      })
      .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, "ko"));

    const fromIdx = siblings.findIndex((t) => t.id === sourceId);
    const toIdx = siblings.findIndex((t) => t.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;

    const reordered = [...siblings];
    const [moved] = reordered.splice(fromIdx, 1);
    if (!moved) return;
    reordered.splice(toIdx, 0, moved);

    const updates = reordered
      .map((t, index) => ({ id: t.id, position: index }))
      .filter((u, index) => reordered[index]?.position !== u.position);

    if (updates.length > 0) {
      reorderMutation.mutate(updates);
    }
  };

  const viewTabs = (compact: boolean) => (
    <div
      role="tablist"
      aria-label="보기 방식"
      className="inline-flex items-center p-0.5 rounded-selector bg-surface-lowered shrink-0"
    >
      <Link
        to="/admin/teams"
        search={{}}
        role="tab"
        aria-selected={viewMode === "list"}
        className={`inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap rounded-[5px] ${
          compact ? "h-7 px-2.5 text-[12px]" : "h-8 px-3 text-[12.5px]"
        } ${
          viewMode === "list"
            ? "bg-surface border border-surface/70 text-normal font-medium"
            : "border border-transparent text-quiet hover:text-normal"
        }`}
      >
        <Icon
          name="layout-list"
          variant={viewMode === "list" ? "duotone" : "linear"}
          size={compact ? 14 : 15}
          className={viewMode === "list" ? "text-brand" : undefined}
        />
        <span>목록</span>
      </Link>
      <Link
        to="/admin/teams"
        search={{ view: "org" }}
        role="tab"
        aria-selected={viewMode === "org"}
        className={`inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap rounded-[5px] ${
          compact ? "h-7 px-2.5 text-[12px]" : "h-8 px-3 text-[12.5px]"
        } ${
          viewMode === "org"
            ? "bg-surface border border-surface/70 text-normal font-medium"
            : "border border-transparent text-quiet hover:text-normal"
        }`}
      >
        <Icon
          name="workflow"
          variant={viewMode === "org" ? "duotone" : "linear"}
          size={compact ? 14 : 15}
          className={viewMode === "org" ? "text-brand" : undefined}
        />
        <span>조직도</span>
      </Link>
    </div>
  );

  if (teamsQuery.isPending && teams.length === 0) {
    return (
      <div className="cowork-v2-page items-center justify-center py-24">
        <Spinner />
      </div>
    );
  }

  // 4-T0 / 4-T0M: 0개 빈 상태 (상단 CTA · 검색 · 보기 전환 탭 숨김)
  if (teams.length === 0) {
    return (
      <div className="cowork-v2-page">
        <header className="cowork-mobile-bar md:hidden">
          <div className="cowork-mobile-bar-left">
            <Link
              to="/admin"
              aria-label="설정 목록으로 돌아가기"
              className="cowork-liquid-glass-btn"
            >
              <Icon name="arrow-left" size={18} />
            </Link>
            <h1 className="text-[18px] leading-6 tracking-[-0.025em] font-semibold text-normal pl-0.5">
              팀
            </h1>
          </div>
        </header>

        <div className="flex-1 px-4 md:px-10 pt-[72px] md:pt-9 pb-10 flex flex-col gap-5">
          <header className="hidden md:flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <div className="flex items-baseline gap-2">
                <h1 className="text-[22px] leading-7 font-semibold tracking-[-0.025em] text-normal">
                  팀
                </h1>
                <span className="text-[12px] font-medium text-quiet tabular-nums">0개</span>
              </div>
              <p className="text-[13.5px] leading-5 text-quiet">멤버들의 소속 팀을 관리해요.</p>
            </div>
          </header>

          <div className="flex-1 flex flex-col justify-center md:flex-none md:justify-start gap-5 md:gap-6 md:pt-8">
            <div>
              <CoworkEmptyState
                kind="empty"
                title="아직 만든 팀이 없어요"
                description="필요할 때 팀을 만들어 소속을 나눌 수 있어요."
                actions={
                  <button
                    type="button"
                    onClick={() => openCreateModal()}
                    className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-field bg-brand hover:opacity-90 text-brand-on-loud text-[13px] font-medium transition-opacity"
                  >
                    <Icon name="plus" size={15} />
                    <span>첫 팀 만들기</span>
                  </button>
                }
              />
            </div>

            <div className="pt-5 border-t border-surface/80 flex flex-wrap items-center justify-center gap-1.5 md:gap-2 px-1">
              {TEAM_QUICK_TEMPLATES.map((tpl) => {
                const style = resolveTeamColorStyle(tpl.colorHex);
                return (
                  <button
                    key={tpl.slug}
                    type="button"
                    onClick={() => openCreateModal({ preset: tpl })}
                    className="h-9 md:h-8 px-3 rounded-full bg-surface-lowered hover:bg-neutral-quiet text-normal text-[13px] md:text-[12px] font-medium transition-colors inline-flex items-center gap-1.5"
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: style.solid }}
                      aria-hidden="true"
                    />
                    <span>{tpl.name}</span>
                    <span
                      className="hidden md:inline font-mono text-[11px]"
                      style={{ color: style.fg }}
                    >
                      @{tpl.slug}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <AdminTeamCreateModal
          open={createOpen}
          teams={teams}
          users={users}
          defaultParentId={createParentId}
          initialPreset={createPreset}
          onClose={() => setCreateOpen(false)}
        />
      </div>
    );
  }

  const deleteChildren = deleteTarget
    ? teams.filter((t) => t.parentId === deleteTarget.team.id)
    : [];
  const deleteExtras = deleteTarget
    ? resolveTeamExtras(deleteTarget.team)
    : null;
  const deleteColor = deleteExtras ? resolveTeamColorStyle(deleteExtras.colorHex) : null;
  const deleteDesc =
    deleteChildren.length > 0
      ? deleteChildren.length === 1
        ? `하위 팀 ${deleteChildren[0]?.name ?? ""}은 최상위로 이동해요. 멤버 계정과 문서는 그대로 유지돼요.`
        : `하위 팀 ${deleteChildren[0]?.name ?? ""} 외 ${deleteChildren.length - 1}개는 최상위로 이동해요. 멤버 계정과 문서는 그대로 유지돼요.`
      : "멤버 계정과 문서는 그대로 유지돼요. 되돌릴 수 없으니 신중하게 확인해 주세요.";

  return (
    <div className="cowork-v2-page" ref={menuContainerRef}>
      {/* 모바일 플로팅 56px 헤더 */}
      <header className="cowork-mobile-bar md:hidden">
        <div className="cowork-mobile-bar-left">
          <Link
            to="/admin"
            aria-label="설정 목록으로 돌아가기"
            className="cowork-liquid-glass-btn"
          >
            <Icon name="arrow-left" size={18} />
          </Link>
          <h1 className="text-[18px] leading-6 tracking-[-0.025em] font-semibold text-normal pl-0.5">
            팀
          </h1>
        </div>
        <div className="cowork-mobile-bar-right">
          {viewMode === "list" ? (
            <button
              type="button"
              aria-label="팀 검색"
              aria-expanded={mobileSearchOpen}
              onClick={() => {
                setMobileSearchOpen((prev) => !prev);
                if (mobileSearchOpen) setSearchText("");
              }}
              className="cowork-liquid-glass-btn"
            >
              <Icon name="search" size={17} />
            </button>
          ) : null}
          <button
            type="button"
            aria-label="팀 만들기"
            onClick={() => openCreateModal()}
            className="cowork-liquid-primary-pill w-9 h-9 px-0 rounded-full"
          >
            <Icon name="plus" size={17} />
          </button>
        </div>
      </header>

      {/* 모바일 서브헤더 */}
      <div className="md:hidden mt-[56px] px-5 pt-2 pb-2.5 border-b border-surface/70 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-quiet tabular-nums">{teams.length}개</span>
          {viewTabs(true)}
        </div>
        {viewMode === "list" && mobileSearchOpen ? (
          <label className="relative block">
            <Icon
              name="search"
              size={16}
              className="text-quiet absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="팀 검색"
              className="cowork-input h-9 pl-9 pr-8"
              autoFocus
            />
            {searchText ? (
              <button
                type="button"
                aria-label="검색어 지우기"
                onClick={() => setSearchText("")}
                className="w-6 h-6 rounded-selector inline-flex items-center justify-center text-quiet hover:text-normal hover:bg-neutral-quiet/70 absolute right-1.5 top-1/2 -translate-y-1/2"
              >
                <Icon name="close" size={13} />
              </button>
            ) : null}
          </label>
        ) : null}
      </div>

      {/* 데스크톱 헤더 + 툴바 */}
      <div className="hidden md:flex flex-col gap-6 px-10 pt-9 pb-6">
        <header className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-baseline gap-2">
              <h1 className="text-[22px] leading-7 font-semibold tracking-[-0.025em] text-normal">
                팀
              </h1>
              <span className="text-[12px] font-medium text-quiet tabular-nums">
                {teams.length}개
              </span>
            </div>
            <p className="text-[13.5px] leading-5 text-quiet">멤버들의 소속 팀을 관리해요.</p>
          </div>
          <button
            type="button"
            onClick={() => openCreateModal()}
            className="cowork-liquid-primary-pill px-4 shrink-0"
          >
            <Icon name="plus" size={15} />
            <span>팀 만들기</span>
          </button>
        </header>

        <div className="flex items-center justify-between gap-4">
          <label className="relative w-[220px] shrink-0">
            <Icon
              name="search"
              size={16}
              className="text-quiet absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="검색"
              className="cowork-input h-9 pl-9 pr-8"
            />
            {searchText ? (
              <button
                type="button"
                aria-label="검색어 지우기"
                onClick={() => setSearchText("")}
                className="w-6 h-6 rounded-selector inline-flex items-center justify-center text-quiet hover:text-normal hover:bg-neutral-quiet/70 absolute right-1.5 top-1/2 -translate-y-1/2"
              >
                <Icon name="close" size={13} />
              </button>
            ) : null}
          </label>
          {viewTabs(false)}
        </div>
      </div>

      {/* 4-T / 4-TM: 목록 보기 */}
      {viewMode === "list" ? (
        <>
          {/* 데스크톱 오픈 캔버스 테이블 */}
          <div className="hidden md:block px-10 pb-12">
            <div className="-mx-3.5">
              <table className="cowork-table" aria-label="팀 목록">
                <thead>
                  <tr>
                    <th scope="col" className="w-[50%]">
                      팀
                    </th>
                    <th scope="col" className="w-[18%]">
                      리더
                    </th>
                    <th scope="col" className="w-[22%]">
                      멤버
                    </th>
                    <th scope="col" className="w-[10%] text-right">
                      <span className="sr-only">동작</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleListRows.map((row) => {
                    const { team, depth, hasChildren, ancestorHasNext, isLastChild } = row;
                    const extras = resolveTeamExtras(team);
                    const colorStyle = resolveTeamColorStyle(extras.colorHex);
                    const isCollapsed = collapsedIds.has(team.id);
                    const isDropTarget = dropTargetId === team.id && draggingId !== team.id;
                    const showTreeLines = !normalizedQuery && depth > 0;
                    const indentPx = showTreeLines ? 36 + (depth - 1) * 24 : 0;

                    return (
                      <tr
                        key={team.id}
                        draggable={!normalizedQuery}
                        onDragStart={(e) => {
                          if (normalizedQuery) return;
                          setDraggingId(team.id);
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", team.id);
                        }}
                        onDragOver={(e) => {
                          if (normalizedQuery || !draggingId || draggingId === team.id) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                          if (dropTargetId !== team.id) setDropTargetId(team.id);
                        }}
                        onDragLeave={() => {
                          if (dropTargetId === team.id) setDropTargetId(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const sourceId = draggingId ?? e.dataTransfer.getData("text/plain");
                          setDraggingId(null);
                          setDropTargetId(null);
                          if (sourceId) handleSiblingDrop(sourceId, team.id);
                        }}
                        onDragEnd={() => {
                          setDraggingId(null);
                          setDropTargetId(null);
                        }}
                        onClick={() => {
                          void navigate({
                            to: "/admin/teams/$teamId",
                            params: { teamId: team.id },
                          });
                        }}
                        className={`group cursor-pointer ${
                          draggingId === team.id ? "opacity-50" : ""
                        } ${isDropTarget ? "outline-2 outline-brand/50 -outline-offset-2" : ""}`}
                      >
                        <td className="relative">
                          {showTreeLines
                            ? ancestorHasNext.slice(0, -1).map((hasNext, idx) =>
                                hasNext ? (
                                  <span
                                    key={idx}
                                    aria-hidden="true"
                                    className="pointer-events-none absolute top-0 bottom-0 w-[1.25px] bg-[#D0D0D8]"
                                    style={{ left: `${47 + idx * 24}px` }}
                                  />
                                ) : null,
                              )
                            : null}
                          {showTreeLines ? (
                            <>
                              <svg
                                className="pointer-events-none absolute top-0 text-[#D0D0D8]"
                                style={{ left: `${47 + (depth - 1) * 24}px` }}
                                width="26"
                                height="37"
                                viewBox="0 0 26 37"
                                fill="none"
                                aria-hidden="true"
                              >
                                <path
                                  d="M1 0V27A9 9 0 0 0 10 36H24"
                                  stroke="currentColor"
                                  strokeWidth="1.25"
                                  strokeLinecap="round"
                                />
                              </svg>
                              {!isLastChild ? (
                                <span
                                  aria-hidden="true"
                                  className="pointer-events-none absolute top-[28px] bottom-0 w-[1.25px] bg-[#D0D0D8]"
                                  style={{ left: `${47 + (depth - 1) * 24}px` }}
                                />
                              ) : null}
                            </>
                          ) : null}

                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex shrink-0"
                            >
                              <DragHandleDots className="w-4 h-5" />
                            </span>

                            {showTreeLines ? (
                              <span
                                className="shrink-0"
                                style={{ width: `${indentPx}px` }}
                                aria-hidden="true"
                              />
                            ) : hasChildren && !normalizedQuery ? (
                              <button
                                type="button"
                                aria-label={isCollapsed ? "하위 팀 펼치기" : "하위 팀 접기"}
                                aria-expanded={!isCollapsed}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleCollapse(team.id);
                                }}
                                className="w-5 h-5 rounded-[4px] inline-flex items-center justify-center text-quiet hover:text-normal hover:bg-surface-lowered shrink-0 transition-colors"
                              >
                                <Icon
                                  name={isCollapsed ? "chevron-right" : "chevron-down"}
                                  size={13}
                                />
                              </button>
                            ) : (
                              <span className="w-5 h-5 shrink-0" aria-hidden="true" />
                            )}

                            {extras.icon ? (
                              <Icon
                                name={extras.icon}
                                size={17}
                                style={{ color: colorStyle.solid }}
                              />
                            ) : (
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0 mx-[3.5px]"
                                style={{ backgroundColor: colorStyle.solid }}
                                aria-hidden="true"
                              />
                            )}

                            <div className="flex flex-col min-w-0 gap-0.5 pl-0.5">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-[14px] leading-5 font-semibold text-normal truncate">
                                  {team.name}
                                </span>
                                <span
                                  className="inline-flex items-center h-[22px] px-2 rounded-selector font-mono text-[11.5px] leading-4 font-medium shrink-0"
                                  style={{ backgroundColor: colorStyle.bg, color: colorStyle.fg }}
                                >
                                  @{team.slug}
                                </span>
                              </div>
                              {team.description ? (
                                <span className="text-[12.5px] leading-4 text-quiet truncate">
                                  {team.description}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </td>

                        <td>
                          {team.leadUser ? (
                            <div className="flex items-center gap-2 min-w-0">
                              <img
                                src={avatarPresetDataUri({
                                  crew,
                                  seed: team.leadUser.email || team.leadUser.id,
                                })}
                                alt=""
                                className="w-6 h-6 rounded-full object-cover shrink-0 bg-surface-lowered"
                              />
                              <span className="text-[12.5px] font-medium text-normal truncate">
                                {team.leadUser.displayName}
                              </span>
                            </div>
                          ) : (
                            <span className="text-[12.5px] text-quiet">미지정</span>
                          )}
                        </td>

                        <td>
                          <div className="flex items-center gap-2.5">
                            {team.members.length > 0 ? (
                              <div className="flex items-center -space-x-1 shrink-0">
                                {team.members.slice(0, 4).map((m) => (
                                  <img
                                    key={m.userId}
                                    src={avatarPresetDataUri({
                                      crew,
                                      seed: m.email || m.userId,
                                    })}
                                    alt={m.displayName}
                                    title={m.isPrimary ? m.displayName : `${m.displayName} (겸직)`}
                                    className="w-7 h-7 rounded-full object-cover ring-2 ring-[var(--hkui-sys-color-surface-default)] bg-surface-lowered"
                                  />
                                ))}
                              </div>
                            ) : null}
                            <span className="text-[12.5px] text-quiet tabular-nums whitespace-nowrap">
                              {team.memberCount}명
                            </span>
                          </div>
                        </td>

                        <td
                          className="text-right relative"
                          data-team-menu-root=""
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            aria-label={`${team.name} 메뉴`}
                            onClick={() =>
                              setOpenMenuId((prev) => (prev === team.id ? null : team.id))
                            }
                            className="inline-flex items-center justify-center w-8 h-8 rounded-selector text-quiet hover:text-normal hover:bg-surface-lowered transition-colors"
                          >
                            <Icon name="menu-dots-vertical" size={17} />
                          </button>

                          {openMenuId === team.id ? (
                            <div className="cowork-menu-popover absolute right-3.5 top-[48px] z-30">
                              <Link
                                to="/admin/teams/$teamId"
                                params={{ teamId: team.id }}
                                onClick={() => setOpenMenuId(null)}
                                className="cowork-menu-item no-underline"
                              >
                                <Icon name="edit" size={14} />
                                <span>상세 보기</span>
                              </Link>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  openCreateModal({ parentId: team.id });
                                }}
                                className="cowork-menu-item"
                              >
                                <Icon name="plus" size={14} />
                                <span>하위 팀 추가</span>
                              </button>
                              <button
                                type="button"
                                data-danger=""
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setDeleteTarget(row);
                                }}
                                className="cowork-menu-item"
                              >
                                <Icon name="trash" size={14} />
                                <span>삭제</span>
                              </button>
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {visibleListRows.length === 0 ? (
                <div className="pt-4">
                  <CoworkEmptyState
                    kind="search"
                    layout="compact"
                    title={
                      searchText.trim()
                        ? `'${searchText.trim()}'에 맞는 팀이 없어요`
                        : "일치하는 팀이 없어요"
                    }
                    description="다른 팀 이름, 슬러그, 리더 이름으로 다시 찾아보세요."
                    actions={
                      <button
                        type="button"
                        onClick={() => setSearchText("")}
                        className="cowork-btn-secondary h-9 px-3.5 text-[13px]"
                      >
                        <Icon name="refresh" size={14} />
                        <span>검색어 초기화</span>
                      </button>
                    }
                  />
                </div>
              ) : null}
            </div>
          </div>

          {/* 모바일 팀 목록 (4-TM) */}
          <div className="md:hidden pb-10">
            {visibleListRows.length === 0 ? (
              <div className="px-5 pt-4">
                <CoworkEmptyState
                  kind="search"
                  layout="compact"
                  title={
                    searchText.trim()
                      ? `'${searchText.trim()}'에 맞는 팀이 없어요`
                      : "일치하는 팀이 없어요"
                  }
                  description="다른 팀 이름, 슬러그, 리더 이름으로 다시 찾아보세요."
                  actions={
                    <button
                      type="button"
                      onClick={() => setSearchText("")}
                      className="cowork-btn-secondary h-9 px-3.5 text-[13px]"
                    >
                      <Icon name="refresh" size={14} />
                      <span>검색어 초기화</span>
                    </button>
                  }
                />
              </div>
            ) : (
              <ul aria-label="팀 목록" className="flex flex-col pt-1">
                {visibleListRows.map((row, idx) => {
                  const { team, depth, hasChildren, isLastChild } = row;
                  const extras = resolveTeamExtras(team);
                  const colorStyle = resolveTeamColorStyle(extras.colorHex);
                  const isCollapsed = collapsedIds.has(team.id);
                  const showTreeLines = !normalizedQuery && depth > 0;
                  const isLastRow = idx === visibleListRows.length - 1;

                  return (
                    <li
                      key={team.id}
                      draggable={!normalizedQuery}
                      onDragStart={(e) => {
                        if (normalizedQuery) return;
                        setDraggingId(team.id);
                        e.dataTransfer.setData("text/plain", team.id);
                      }}
                      onDragOver={(e) => {
                        if (normalizedQuery || !draggingId || draggingId === team.id) return;
                        e.preventDefault();
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const sourceId = draggingId ?? e.dataTransfer.getData("text/plain");
                        setDraggingId(null);
                        if (sourceId) handleSiblingDrop(sourceId, team.id);
                      }}
                      onDragEnd={() => setDraggingId(null)}
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          void navigate({
                            to: "/admin/teams/$teamId",
                            params: { teamId: team.id },
                          });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            void navigate({
                              to: "/admin/teams/$teamId",
                              params: { teamId: team.id },
                            });
                          }
                        }}
                        className="relative pl-3.5 pr-5 py-4 flex items-center justify-between gap-3 active:bg-surface-raised cursor-pointer"
                      >
                        {showTreeLines ? (
                          <>
                            <svg
                              className="pointer-events-none absolute left-[43px] top-0 text-[#D0D0D8]"
                              width="21"
                              height="37"
                              viewBox="0 0 21 37"
                              fill="none"
                              aria-hidden="true"
                            >
                              <path
                                d="M1 0V28A8 8 0 0 0 9 36H19"
                                stroke="currentColor"
                                strokeWidth="1.25"
                                strokeLinecap="round"
                              />
                            </svg>
                            {!isLastChild ? (
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute left-[43px] top-[28px] bottom-0 w-[1.25px] bg-[#D0D0D8]"
                              />
                            ) : null}
                          </>
                        ) : null}

                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <DragHandleDots className="w-3.5 h-5" />
                          {showTreeLines ? (
                            <span
                              className="shrink-0"
                              style={{ width: `${28 + Math.max(0, depth - 1) * 12}px` }}
                              aria-hidden="true"
                            />
                          ) : hasChildren && !normalizedQuery ? (
                            <button
                              type="button"
                              aria-label={isCollapsed ? "하위 팀 펼치기" : "하위 팀 접기"}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleCollapse(team.id);
                              }}
                              className="w-4 h-4 inline-flex items-center justify-center text-quiet shrink-0"
                            >
                              <Icon
                                name={isCollapsed ? "chevron-right" : "chevron-down"}
                                size={13}
                              />
                            </button>
                          ) : (
                            <span className="w-4 h-4 shrink-0" aria-hidden="true" />
                          )}

                          {extras.icon ? (
                            <Icon
                              name={extras.icon}
                              size={17}
                              style={{ color: colorStyle.solid }}
                            />
                          ) : (
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0 mx-[3.5px]"
                              style={{ backgroundColor: colorStyle.solid }}
                              aria-hidden="true"
                            />
                          )}

                          <div className="flex flex-col min-w-0 gap-0.5 pl-0.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-[14px] leading-5 font-semibold text-normal truncate">
                                {team.name}
                              </span>
                              <span
                                className="inline-flex items-center h-[22px] px-2 rounded-selector font-mono text-[11.5px] leading-4 font-medium shrink-0"
                                style={{ backgroundColor: colorStyle.bg, color: colorStyle.fg }}
                              >
                                @{team.slug}
                              </span>
                            </div>
                            <span className="text-[12px] leading-4 text-quiet truncate">
                              리더 {team.leadUser?.displayName ?? "미지정"} · {team.memberCount}명
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {team.members.length > 0 ? (
                            <div className="flex items-center -space-x-1">
                              {team.members.slice(0, 2).map((m) => (
                                <img
                                  key={m.userId}
                                  src={avatarPresetDataUri({
                                    crew,
                                    seed: m.email || m.userId,
                                  })}
                                  alt=""
                                  className="w-6 h-6 rounded-full object-cover ring-2 ring-[var(--hkui-sys-color-surface-default)] bg-surface-lowered"
                                />
                              ))}
                            </div>
                          ) : null}
                          <Icon name="chevron-right" size={15} className="text-quiet/75" />
                        </div>
                      </div>
                      {!isLastRow ? (
                        <div className="ml-[60px] mr-5 h-px bg-surface/70" />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      ) : (
        /* 4-TO / 4-TOM: 조직도 보기 */
        <div className="md:px-10 md:pb-12 flex-1 flex flex-col">
          <section
            aria-label="팀 조직도"
            className="cowork-dot-stage relative w-full overflow-auto md:rounded-box md:border md:border-surface/80 min-h-[calc(100dvh-118px)] md:min-h-[540px]"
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
                  {branding.name || "Cowork"}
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
                    params={{ teamId: team.id }}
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
                            className="inline-flex items-center h-[20px] px-1.5 rounded-selector font-mono text-[10.5px] font-medium truncate"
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
                            className="inline-flex items-center h-[22px] px-2 rounded-selector font-mono text-[11.5px] leading-4 font-medium shrink-0"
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
                                <img
                                  src={avatarPresetDataUri({
                                    crew,
                                    seed: team.leadUser.email || team.leadUser.id,
                                  })}
                                  alt=""
                                  className="w-5 h-5 rounded-full object-cover shrink-0 bg-surface-lowered"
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
                                  <img
                                    key={m.userId}
                                    src={avatarPresetDataUri({
                                      crew,
                                      seed: m.email || m.userId,
                                    })}
                                    alt=""
                                    className="w-6 h-6 rounded-full object-cover ring-2 ring-[var(--hkui-sys-color-surface-default)] bg-surface-lowered"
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
                className="w-6 h-6 rounded-full inline-flex items-center justify-center text-quiet hover:text-normal hover:bg-surface-lowered disabled:opacity-40 text-[14px] leading-none"
              >
                -
              </button>
              <span className="px-1.5 font-mono text-[11px] text-quiet tabular-nums">{zoom}%</span>
              <button
                type="button"
                aria-label="확대"
                disabled={zoom >= 140}
                onClick={() => setZoom((z) => Math.min(140, z + 10))}
                className="w-6 h-6 rounded-full inline-flex items-center justify-center text-quiet hover:text-normal hover:bg-surface-lowered disabled:opacity-40 text-[14px] leading-none"
              >
                +
              </button>
            </div>
          </section>
        </div>
      )}

      {/* 새 팀 만들기 모달 / 모바일 바텀 시트 (4-TC / 4-TCM) */}
      <AdminTeamCreateModal
        open={createOpen}
        teams={teams}
        users={users}
        defaultParentId={createParentId}
        initialPreset={createPreset}
        onClose={() => setCreateOpen(false)}
      />

      {/* 팀 삭제 확인 (4-TX / 4-TXM) */}
      <DestructiveConfirmDialog
        open={deleteTarget !== null}
        title="팀을 삭제할까요?"
        summary={
          deleteTarget && deleteExtras && deleteColor ? (
            <div className="rounded-field bg-surface-lowered px-3.5 py-3 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                {deleteExtras.icon ? (
                  <Icon
                    name={deleteExtras.icon}
                    size={16}
                    style={{ color: deleteColor.solid }}
                  />
                ) : (
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: deleteColor.solid }}
                    aria-hidden="true"
                  />
                )}
                <span className="text-[14px] font-semibold text-normal truncate">
                  {deleteTarget.team.name}
                </span>
                <span
                  className="inline-flex items-center h-[20px] px-2 rounded-selector font-mono text-[11px] font-medium shrink-0"
                  style={{ backgroundColor: deleteColor.bg, color: deleteColor.fg }}
                >
                  @{deleteTarget.team.slug}
                </span>
              </div>
              <span className="text-[11px] text-quiet tabular-nums shrink-0">
                하위 {deleteChildren.length} · {deleteTarget.team.memberCount}명
              </span>
            </div>
          ) : null
        }
        description={deleteDesc}
        confirmWord="삭제"
        confirmLabel="팀 삭제"
        busy={deleteMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.team.id);
        }}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
