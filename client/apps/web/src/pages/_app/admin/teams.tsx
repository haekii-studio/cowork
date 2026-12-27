import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Spinner, useToast } from "@haekii-studio/ui-react";
import { AdminTeamCreateModal } from "@/features/admin/admin-team-create-modal";
import { TeamListView } from "@/features/admin/team-list-view";
import { TeamOrgChartView } from "@/features/admin/team-org-chart-view";
import {
  TEAM_QUICK_TEMPLATES,
  buildTeamTreeRows,
  resolveTeamColorStyle,
  resolveTeamExtras,
  type TeamQuickTemplate,
  type TeamTreeRow,
} from "@/features/admin";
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

/**
 * 4-T / 4-TM / 4-TO / 4-TOM / 4-T0 / 4-T0M / 4-TX / 4-TXM. 관리자 · 워크스페이스 · 팀 (/admin/teams).
 * 목록(트리 테이블)과 조직도 캔버스는 features/admin 하위 전용 뷰로 분리해 유지합니다.
 */
function AdminTeamsPage() {
  const { view: searchView } = Route.useSearch();
  const viewMode: TeamsViewMode = searchView === "org" ? "org" : "list";
  const queryClient = useQueryClient();
  const toast = useToast();
  const isMobile = useIsMobile();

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
      className="inline-flex items-center p-0.5 rounded-field bg-surface-lowered border border-[var(--hkui-sys-color-surface-border)] shrink-0"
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
                      className="hidden md:inline text-[11px]"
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
  const deleteExtras = deleteTarget ? resolveTeamExtras(deleteTarget.team) : null;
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

      {viewMode === "list" ? (
        <TeamListView
          rows={visibleListRows}
          searchText={searchText}
          normalizedQuery={normalizedQuery}
          collapsedIds={collapsedIds}
          openMenuId={openMenuId}
          onToggleCollapse={toggleCollapse}
          onToggleMenu={setOpenMenuId}
          onClearSearch={() => setSearchText("")}
          onCreateChild={(parentId) => openCreateModal({ parentId })}
          onRequestDelete={setDeleteTarget}
          onSiblingDrop={handleSiblingDrop}
        />
      ) : (
        <TeamOrgChartView
          teams={teams}
          branding={branding}
          isMobile={isMobile}
          normalizedQuery={normalizedQuery}
          matchesSearch={matchesSearch}
        />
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
                  className="inline-flex items-center h-[20px] px-2 rounded-selector text-[11px] font-medium shrink-0"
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
