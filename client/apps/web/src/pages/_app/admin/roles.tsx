import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Select, Spinner, useToast } from "@haekii-studio/ui-react";
import { AdminRoleCreateModal } from "@/features/admin/admin-role-create-modal";
import {
  deriveDomainLevels,
  resolveDomainIcon,
  resolveDomains,
  summarizeRoleLevels,
} from "@/features/admin/role-permissions-model";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type { PermissionDomainMeta, RoleView } from "@/shared/api/types";
import { hasPermission } from "@/shared/lib/permissions";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { DestructiveConfirmDialog } from "@/shared/ui/destructive-confirm-dialog";
import { Icon } from "@/shared/ui/icon";

type RolesViewMode = "list" | "matrix";

export const Route = createFileRoute("/_app/admin/roles")({
  validateSearch: (search: Record<string, unknown>): { view?: RolesViewMode } => ({
    view: search.view === "matrix" ? "matrix" : undefined,
  }),
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.roles,
        queryFn: () => coworkApi.roles.list(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.permissionCatalog,
        queryFn: () => coworkApi.roles.permissions(),
      }),
    ]),
  component: AdminRolesPage,
});

function RoleShieldBadge({ role }: { role: RoleView }) {
  if (role.isSystem && role.slug === "owner") {
    return (
      <span className="w-8 h-8 rounded-[9px] bg-brand text-brand-on-loud inline-flex items-center justify-center shrink-0">
        <Icon name="shield-lock" variant="duotone" size={17} />
      </span>
    );
  }
  if (role.isSystem) {
    return (
      <span className="w-8 h-8 rounded-[9px] bg-neutral-quiet text-normal inline-flex items-center justify-center shrink-0">
        <Icon name="shield" variant="linear" size={17} />
      </span>
    );
  }
  return (
    <span className="w-8 h-8 rounded-[9px] bg-info-quiet text-info-on-quiet inline-flex items-center justify-center shrink-0">
      <Icon name="shield" variant="duotone" size={17} />
    </span>
  );
}

function LevelTierPill({
  domain,
  levelId,
  compact = false,
}: {
  domain: PermissionDomainMeta;
  levelId: string;
  compact?: boolean;
}) {
  const level = domain.levels.find((l) => l.id === levelId) ?? domain.levels[0];
  if (!level || level.tier === 0) {
    return (
      <span
        className="inline-block w-1.5 h-1.5 rounded-full bg-neutral-normal"
        aria-label="없음"
      />
    );
  }
  const sizeCls = compact ? "h-[20px] px-1.5 text-[10.5px]" : "h-[22px] px-2 text-[11px]";
  const colorCls =
    level.tier === 3
      ? "bg-brand text-brand-on-loud"
      : level.tier === 2
        ? "bg-neutral-quiet text-normal"
        : "bg-surface-lowered text-quiet";
  return (
    <span
      className={`inline-flex items-center justify-center ${sizeCls} rounded-selector font-medium whitespace-nowrap ${colorCls}`}
    >
      {level.label}
    </span>
  );
}

function shortRoleLabel(role: RoleView): string {
  if (role.name.length <= 4) return role.name;
  return role.name.slice(0, 3);
}

/**
 * 4-R / 4-RM / 4-RMX / 4-RMXM / 4-RX / 4-RXM. 관리자 · 역할 (/admin/roles).
 */
function AdminRolesPage() {
  const { view } = Route.useSearch();
  const viewMode: RolesViewMode = view === "matrix" ? "matrix" : "list";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const { data: me } = useQuery(meQueryOptions());
  const rolesQuery = useQuery({
    queryKey: coworkQueryKeys.roles,
    queryFn: () => coworkApi.roles.list(),
  });
  const catalogQuery = useQuery({
    queryKey: coworkQueryKeys.permissionCatalog,
    queryFn: () => coworkApi.roles.permissions(),
  });

  const canManage = hasPermission(me, "roles.manage");
  const roles = rolesQuery.data ?? [];
  const domains = resolveDomains(catalogQuery.data?.domains);

  const [searchText, setSearchText] = useState("");
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RoleView | null>(null);
  const [fallbackRoleId, setFallbackRoleId] = useState("");

  useEffect(() => {
    if (!openMenuId) return;
    const onOutside = () => setOpenMenuId(null);
    window.addEventListener("click", onOutside);
    return () => window.removeEventListener("click", onOutside);
  }, [openMenuId]);

  const fallbackOptions = roles.filter(
    (r) => r.id !== deleteTarget?.id && !(r.isSystem && r.slug === "owner"),
  );
  const defaultMemberRole = fallbackOptions.find((r) => r.isSystem && r.slug === "member");
  const resolvedFallbackId = fallbackRoleId || defaultMemberRole?.id || fallbackOptions[0]?.id || "";

  const deleteMutation = useMutation({
    mutationFn: ({ id, nextFallbackId }: { id: string; nextFallbackId?: string }) =>
      coworkApi.roles.remove(id, nextFallbackId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.roles });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.users });
      toast.show({ title: "역할을 삭제했어요.", color: "success" });
      setDeleteTarget(null);
      setFallbackRoleId("");
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "역할 삭제에 실패했어요.",
        color: "danger",
      });
    },
  });

  const normalizedQuery = searchText.trim().toLowerCase();
  const visibleRoles = normalizedQuery
    ? roles.filter(
        (r) =>
          r.name.toLowerCase().includes(normalizedQuery) ||
          r.slug.toLowerCase().includes(normalizedQuery) ||
          r.description.toLowerCase().includes(normalizedQuery),
      )
    : roles;

  const switchView = (next: RolesViewMode) => {
    void navigate({
      to: "/admin/roles",
      search: next === "matrix" ? { view: "matrix" } : {},
      replace: true,
    });
  };

  const viewTabs = (mobile: boolean) => {
    const h = mobile ? "h-8 px-2.5 text-[12px]" : "h-8 px-3 text-[12.5px]";
    const isList = viewMode === "list";
    return (
      <div
        role="tablist"
        aria-label="역할 보기 방식"
        className="inline-flex items-center p-0.5 rounded-[9px] bg-surface-lowered shrink-0"
      >
        <button
          type="button"
          role="tab"
          aria-selected={isList}
          onClick={() => switchView("list")}
          className={`inline-flex items-center gap-1.5 ${h} rounded-[7px] font-medium transition-colors ${
            isList
              ? "bg-surface text-normal border border-surface/80"
              : "text-quiet hover:text-normal"
          }`}
        >
          <Icon name="layout-list" variant={isList ? "duotone" : "linear"} size={14} />
          <span>목록</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={!isList}
          onClick={() => switchView("matrix")}
          className={`inline-flex items-center gap-1.5 ${h} rounded-[7px] font-medium transition-colors ${
            !isList
              ? "bg-surface text-normal border border-surface/80"
              : "text-quiet hover:text-normal"
          }`}
        >
          <Icon name="layers" variant={!isList ? "duotone" : "linear"} size={14} />
          <span>비교표</span>
        </button>
      </div>
    );
  };

  if (rolesQuery.isLoading) {
    return (
      <div className="cowork-v2-page items-center justify-center py-20">
        <Spinner label="역할 목록 불러오는 중" />
      </div>
    );
  }

  return (
    <div className="cowork-v2-page">
      {/* 모바일 플로팅 헤더 */}
      <header className="cowork-mobile-bar">
        <div className="cowork-mobile-bar-left min-w-0">
          <Link to="/admin" aria-label="설정 목록" className="cowork-liquid-glass-btn shrink-0">
            <Icon name="arrow-left" size={18} />
          </Link>
          <h1 className="text-[17px] leading-6 font-semibold tracking-[-0.02em] text-normal truncate">
            {viewMode === "matrix" ? "역할 비교표" : "역할"}
          </h1>
        </div>
        <div className="cowork-mobile-bar-right">
          {viewMode === "list" ? (
            <button
              type="button"
              aria-label="역할 검색"
              onClick={() => setMobileSearchOpen((prev) => !prev)}
              className="cowork-liquid-glass-btn shrink-0"
            >
              <Icon name={mobileSearchOpen ? "close" : "search"} size={17} />
            </button>
          ) : null}
          {canManage ? (
            <button
              type="button"
              aria-label="역할 만들기"
              onClick={() => setCreateOpen(true)}
              className="cowork-liquid-primary-pill w-9 h-9 px-0 shrink-0"
            >
              <Icon name="plus" size={17} />
            </button>
          ) : null}
        </div>
      </header>

      {/* 모바일 서브헤더 */}
      <div className="md:hidden mt-[56px] px-5 pt-2 pb-2.5 border-b border-surface/70 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-quiet tabular-nums">
            {viewMode === "matrix" ? `${domains.length}개 영역 · ${roles.length}역할` : `${roles.length}개 역할 · 1인 1역할`}
          </span>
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
              placeholder="역할 검색"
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
      <div className="hidden md:flex flex-col gap-6 px-10 pt-9 pb-5">
        <header className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-baseline gap-2">
              <h1 className="text-[22px] leading-7 font-semibold tracking-[-0.025em] text-normal">
                역할
              </h1>
              <span className="text-[12px] font-medium text-quiet tabular-nums">
                {viewMode === "matrix" ? `${domains.length}개 영역 · ${roles.length}역할` : `${roles.length}개`}
              </span>
            </div>
            <p className="text-[13.5px] leading-5 text-quiet break-keep">
              {viewMode === "matrix"
                ? "영역별 행위 수준(조회 · 사용/제안 · 관리)을 한눈에 비교해요."
                : "역할마다 7개 영역의 권한 수준을 정해 멤버에게 1개씩 부여해요."}
            </p>
          </div>
          {canManage ? (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="cowork-liquid-primary-pill px-4 shrink-0"
            >
              <Icon name="plus" size={15} />
              <span>역할 만들기</span>
            </button>
          ) : null}
        </header>

        <div className="flex items-center justify-between gap-4">
          {viewMode === "list" ? (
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
          ) : (
            <div className="flex items-center gap-3 text-[11.5px] text-quiet font-medium">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[3px] bg-brand" />
                관리·승인
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[3px] bg-neutral-quiet border border-surface" />
                사용·제안
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[3px] bg-surface-lowered border border-surface/70" />
                조회
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-neutral-normal" />
                없음
              </span>
            </div>
          )}
          {viewTabs(false)}
        </div>
      </div>

      {/* 목록 보기 */}
      {viewMode === "list" ? (
        <>
          <div className="hidden md:block px-10 pb-12">
            <div className="-mx-3.5">
              <table className="cowork-table" aria-label="역할 목록">
                <thead>
                  <tr>
                    <th className="w-[54%]">역할</th>
                    <th className="w-[26%]">권한 요약</th>
                    <th className="w-[12%]">멤버</th>
                    <th className="w-[8%] text-right">
                      <span className="sr-only">동작</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRoles.map((role) => {
                    const isOwner = role.isSystem && role.slug === "owner";
                    const badgeLabel = isOwner ? "기본 · 잠금" : role.isSystem ? "기본" : "";
                    const summary = summarizeRoleLevels(role.permissions, domains, isOwner);
                    return (
                      <tr
                        key={role.id}
                        className="cursor-pointer"
                        onClick={() =>
                          void navigate({
                            to: "/admin/roles/$roleId",
                            params: { roleId: role.id },
                          })
                        }
                      >
                        <td>
                          <div className="flex items-center gap-3 min-w-0">
                            <RoleShieldBadge role={role} />
                            <div className="flex flex-col min-w-0 gap-0.5">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-[14px] font-semibold text-normal truncate">
                                  {role.name}
                                </span>
                                <span className="inline-flex items-center h-[20px] px-1.5 rounded-selector bg-surface-lowered font-mono text-[11px] leading-4 text-quiet shrink-0">
                                  {role.slug}
                                </span>
                                {badgeLabel ? (
                                  <span
                                    className={`inline-flex items-center h-[20px] px-1.5 rounded-selector text-[11px] leading-4 shrink-0 ${
                                      isOwner
                                        ? "bg-neutral-quiet text-normal font-medium"
                                        : "bg-surface-lowered text-quiet"
                                    }`}
                                  >
                                    {badgeLabel}
                                  </span>
                                ) : null}
                              </div>
                              {role.description ? (
                                <span className="text-[12.5px] leading-4 text-quiet truncate">
                                  {role.description}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap">
                          <span className="text-[12.5px] text-normal tabular-nums">{summary}</span>
                        </td>
                        <td className="whitespace-nowrap">
                          <span className="text-[13px] text-quiet tabular-nums">
                            {role.memberCount}명
                          </span>
                        </td>
                        <td
                          className="relative text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {isOwner || !canManage ? (
                            <span className="inline-flex items-center justify-center w-8 h-8 text-quiet/70">
                              <Icon name="chevron-right" size={16} />
                            </span>
                          ) : (
                            <>
                              <button
                                type="button"
                                aria-label={`${role.name} 메뉴`}
                                onClick={() =>
                                  setOpenMenuId((prev) => (prev === role.id ? null : role.id))
                                }
                                className="inline-flex items-center justify-center w-8 h-8 rounded-selector text-quiet hover:text-normal hover:bg-surface-lowered transition-colors"
                              >
                                <Icon name="menu-dots-vertical" size={17} />
                              </button>
                              {openMenuId === role.id ? (
                                <div
                                  role="menu"
                                  className="cowork-menu-popover absolute right-3.5 top-12 z-30"
                                >
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="cowork-menu-item"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      void navigate({
                                        to: "/admin/roles/$roleId",
                                        params: { roleId: role.id },
                                      });
                                    }}
                                  >
                                    <span>상세 보기</span>
                                  </button>
                                  {!role.isSystem ? (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      data-danger=""
                                      className="cowork-menu-item"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        setFallbackRoleId("");
                                        setDeleteTarget(role);
                                      }}
                                    >
                                      <span>삭제</span>
                                    </button>
                                  ) : null}
                                </div>
                              ) : null}
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {visibleRoles.length === 0 ? (
                <div className="pt-4">
                  <CoworkEmptyState
                    kind="search"
                    layout="compact"
                    title={
                      searchText.trim()
                        ? `'${searchText.trim()}'에 맞는 역할이 없어요`
                        : "일치하는 역할이 없어요"
                    }
                    description="다른 역할 이름이나 슬러그로 다시 찾아보세요."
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

            <p className="mt-5 pt-3 border-t border-surface/75 text-[12px] leading-5 text-quiet">
              역할은 기능 권한을 정해요. 어느 팀의 공간과 에이전트에 접근할지는{" "}
              <Link to="/admin/teams" className="font-medium text-normal hover:underline">
                팀
              </Link>{" "}
              메뉴에서 나눠요.
            </p>
          </div>

          {/* 모바일 목록 */}
          <div className="md:hidden pb-10">
            {visibleRoles.length === 0 ? (
              <div className="px-5 pt-4">
                <CoworkEmptyState
                  kind="search"
                  layout="compact"
                  title={
                    searchText.trim()
                      ? `'${searchText.trim()}'에 맞는 역할이 없어요`
                      : "일치하는 역할이 없어요"
                  }
                  description="다른 역할 이름이나 슬러그로 다시 찾아보세요."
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
              <ul aria-label="역할 목록" className="flex flex-col pt-1">
                {visibleRoles.map((role, idx) => {
                  const isOwner = role.isSystem && role.slug === "owner";
                  const badgeLabel = isOwner ? "기본 · 잠금" : role.isSystem ? "기본" : "";
                  const summary = summarizeRoleLevels(role.permissions, domains, isOwner);
                  return (
                    <li key={role.id}>
                      <Link
                        to="/admin/roles/$roleId"
                        params={{ roleId: role.id }}
                        className="flex items-center gap-3 px-5 py-3.5 active:bg-surface-raised transition-colors"
                      >
                        <RoleShieldBadge role={role} />
                        <div className="flex flex-col min-w-0 flex-1 gap-0.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[14.5px] font-semibold text-normal truncate">
                              {role.name}
                            </span>
                            {badgeLabel ? (
                              <span
                                className={`inline-flex items-center h-[19px] px-1.5 rounded-selector text-[10.5px] leading-4 shrink-0 ${
                                  isOwner
                                    ? "bg-neutral-quiet text-normal font-medium"
                                    : "bg-surface-lowered text-quiet"
                                }`}
                              >
                                {badgeLabel}
                              </span>
                            ) : null}
                          </div>
                          <span className="text-[12.5px] leading-4 text-quiet truncate tabular-nums">
                            {summary} · {role.memberCount}명
                          </span>
                        </div>
                        <Icon name="chevron-right" size={16} className="text-quiet shrink-0" />
                      </Link>
                      {idx < visibleRoles.length - 1 ? (
                        <div className="ml-[64px] mr-5 h-px bg-surface/80" />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      ) : (
        /* 비교표 보기 (7도메인 × 역할) */
        <>
          <div className="hidden md:block px-10 pb-12">
            <div className="-mx-3">
              <table className="cowork-table" aria-label="역할별 권한 비교표">
                <thead>
                  <tr>
                    <th className="px-3">영역</th>
                    {roles.map((role) => (
                      <th key={role.id} className="text-center px-1.5" title={role.name}>
                        <Link
                          to="/admin/roles/$roleId"
                          params={{ roleId: role.id }}
                          className="text-[12px] font-medium text-normal hover:underline whitespace-nowrap"
                        >
                          {shortRoleLabel(role)}
                        </Link>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {domains.map((domain) => (
                    <tr key={domain.id}>
                      <td className="px-3 py-3.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-8 h-8 rounded-[8px] bg-surface-lowered inline-flex items-center justify-center shrink-0">
                            <Icon
                              name={resolveDomainIcon(domain.icon)}
                              size={16}
                              className="text-quiet"
                            />
                          </span>
                          <div className="flex flex-col min-w-0">
                            <span className="text-[13.5px] font-medium text-normal truncate">
                              {domain.label}
                            </span>
                            <span className="text-[11.5px] leading-4 text-quiet truncate">
                              {domain.description}
                            </span>
                          </div>
                        </div>
                      </td>
                      {roles.map((role) => {
                        const levels = deriveDomainLevels(role.permissions, domains);
                        return (
                          <td key={role.id} className="text-center px-1.5">
                            <LevelTierPill domain={domain} levelId={levels[domain.id]} />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-5 pt-3 border-t border-surface/75 text-[12px] leading-5 text-quiet">
              상위 단계를 선택하면 하위 조회·사용 권한이 자동으로 포함돼 모순 상태가 생기지 않아요.
            </p>
          </div>

          <div className="md:hidden pb-10 overflow-x-auto">
            <table className="w-max min-w-full border-collapse" aria-label="모바일 역할 비교표">
              <thead>
                <tr>
                  <th className="sticky left-0 bg-surface z-[2] px-4 py-2.5 text-left text-[11px] font-medium text-quiet border-b border-surface border-r border-surface/60 min-w-[138px]">
                    영역
                  </th>
                  {roles.map((role) => (
                    <th
                      key={role.id}
                      className="px-2 py-2.5 text-center text-[11px] font-medium text-quiet border-b border-surface whitespace-nowrap min-w-[68px]"
                    >
                      {shortRoleLabel(role)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {domains.map((domain) => (
                  <tr key={domain.id}>
                    <td className="sticky left-0 bg-surface z-[1] px-4 py-3 border-b border-surface/70 border-r border-surface/60 min-w-[138px] max-w-[138px]">
                      <div className="text-[12.5px] font-medium text-normal truncate">
                        {domain.label}
                      </div>
                      <div className="text-[10.5px] text-quiet truncate">
                        {domain.levels.slice(1).map((l) => l.label).join(" · ")}
                      </div>
                    </td>
                    {roles.map((role) => {
                      const levels = deriveDomainLevels(role.permissions, domains);
                      return (
                        <td
                          key={role.id}
                          className="px-1.5 py-3 text-center border-b border-surface/70"
                        >
                          <LevelTierPill domain={domain} levelId={levels[domain.id]} compact />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <AdminRoleCreateModal
        open={createOpen}
        roles={roles}
        actorPermissions={me?.permissions}
        isOwner={me?.role === "owner"}
        onClose={() => setCreateOpen(false)}
        onCreated={(created) => {
          void navigate({ to: "/admin/roles/$roleId", params: { roleId: created.id } });
        }}
      />

      <DestructiveConfirmDialog
        open={Boolean(deleteTarget)}
        title="역할을 삭제할까요?"
        summary={
          deleteTarget ? (
            <div className="rounded-field bg-surface-lowered px-3.5 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <RoleShieldBadge role={deleteTarget} />
                <div className="flex flex-col min-w-0">
                  <span className="text-[14px] font-semibold text-normal truncate">
                    {deleteTarget.name}
                  </span>
                  <span className="font-mono text-[11.5px] text-quiet truncate">
                    {deleteTarget.slug}
                  </span>
                </div>
              </div>
              <span className="text-[11px] leading-4 px-2 py-0.5 rounded-selector bg-surface border border-surface text-quiet shrink-0 tabular-nums">
                멤버 {deleteTarget.memberCount}명
              </span>
            </div>
          ) : null
        }
        description={
          deleteTarget && deleteTarget.memberCount > 0
            ? `삭제한 역할은 되돌릴 수 없어요. 현재 배정된 멤버 ${deleteTarget.memberCount}명을 전환할 역할을 먼저 선택해 주세요.`
            : "삭제한 역할은 되돌릴 수 없어요."
        }
        extraField={
          deleteTarget && deleteTarget.memberCount > 0 ? (
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-normal">
                기존 멤버 {deleteTarget.memberCount}명 전환 역할
              </span>
              <Select
                value={resolvedFallbackId}
                onChange={(e) => setFallbackRoleId(e.target.value)}
              >
                {fallbackOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.name}
                    {opt.isSystem ? " (기본)" : ""}
                  </option>
                ))}
              </Select>
            </label>
          ) : null
        }
        confirmWord="삭제"
        confirmLabel="역할 삭제"
        busy={deleteMutation.isPending}
        onConfirm={() => {
          if (!deleteTarget) return;
          deleteMutation.mutate({
            id: deleteTarget.id,
            nextFallbackId: deleteTarget.memberCount > 0 ? resolvedFallbackId : undefined,
          });
        }}
        onClose={() => {
          setDeleteTarget(null);
          setFallbackRoleId("");
        }}
      />
    </div>
  );
}
