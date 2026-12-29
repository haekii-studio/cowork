import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BottomSheet, Popover, SegmentedControl, Select, Spinner, TextField, useToast } from "@haekii-studio/ui-react";
import {
  buildPermissionsFromDomainLevels,
  deriveDomainLevels,
  resolveDomainIcon,
  resolveDomains,
  type RoleDomainLevelMap,
} from "@/features/admin";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type { PermissionDomainId, RoleView, UserView } from "@/shared/api/types";
import { hasPermission } from "@/shared/lib/permissions";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { DestructiveConfirmDialog } from "@/shared/ui/destructive-confirm-dialog";
import { DirtyActionBar } from "@/shared/ui/dirty-action-bar";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";
import { UserAvatar } from "@/shared/ui/user-avatar";

type RoleDetailTab = "permissions" | "members";

export const Route = createFileRoute("/_app/admin/roles_/$roleId")({
  beforeLoad: ({ params }) => {
    if (params.roleId === "new") {
      throw redirect({ to: "/admin/roles" });
    }
  },
  validateSearch: (search: Record<string, unknown>): { tab?: RoleDetailTab } => ({
    tab: search.tab === "members" ? "members" : undefined,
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
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.users,
        queryFn: () => coworkApi.auth.listUsers(),
      }),
    ]),
  component: AdminRoleDetailPage,
});

function RoleHeaderBadge({ role, large = false }: { role: RoleView; large?: boolean }) {
  const boxCls = large ? "w-[72px] h-[72px] rounded-[20px]" : "w-10 h-10 rounded-[10px]";
  const iconSize = large ? 34 : 20;
  if (role.isSystem && role.slug === "owner") {
    return (
      <span className={`${boxCls} bg-brand text-brand-on-loud inline-flex items-center justify-center shrink-0`}>
        <Icon name="shield-lock" variant="duotone" size={iconSize} />
      </span>
    );
  }
  if (role.isSystem) {
    return (
      <span className={`${boxCls} bg-neutral-quiet text-normal inline-flex items-center justify-center shrink-0`}>
        <Icon name="shield" variant="linear" size={iconSize} />
      </span>
    );
  }
  return (
    <span className={`${boxCls} bg-info-quiet text-info-on-quiet inline-flex items-center justify-center shrink-0`}>
      <Icon name="shield" variant="duotone" size={iconSize} />
    </span>
  );
}

/**
 * 4-RD / 4-RDM / 4-RU / 4-RUM. 관리자 · 역할 상세 (/admin/roles/$roleId).
 */
function AdminRoleDetailPage() {
  const { roleId } = Route.useParams();
  const { tab } = Route.useSearch();
  const activeTab: RoleDetailTab = tab === "members" ? "members" : "permissions";

  const { data: me } = useQuery(meQueryOptions());
  const rolesQuery = useQuery({
    queryKey: coworkQueryKeys.roles,
    queryFn: () => coworkApi.roles.list(),
  });
  const catalogQuery = useQuery({
    queryKey: coworkQueryKeys.permissionCatalog,
    queryFn: () => coworkApi.roles.permissions(),
  });
  const usersQuery = useQuery({
    queryKey: coworkQueryKeys.users,
    queryFn: () => coworkApi.auth.listUsers(),
  });

  if (rolesQuery.isLoading) {
    return (
      <div className="cowork-v2-page items-center justify-center py-20">
        <Spinner label="역할 정보 불러오는 중" />
      </div>
    );
  }

  const roles = rolesQuery.data ?? [];
  const role = roles.find((r) => r.publicId === roleId) ?? roles.find((r) => r.id === roleId) ?? null;

  if (!role) {
    return (
      <div className="cowork-v2-page px-5 md:px-10 py-10 flex flex-col gap-4">
        <Link to="/admin/roles" className="inline-flex items-center gap-1 text-[13px] text-quiet hover:text-normal self-start">
          <Icon name="arrow-left" size={14} />
          <span>역할</span>
        </Link>
        <p className="text-[14px] text-quiet">역할을 찾을 수 없어요.</p>
      </div>
    );
  }

  const domains = resolveDomains(catalogQuery.data?.domains);

  return (
    <RoleDetailEditor
      key={`${role.id}:${role.updatedAt}`}
      role={role}
      allRoles={roles}
      domains={domains}
      users={usersQuery.data ?? []}
      activeTab={activeTab}
      canManage={hasPermission(me, "roles.manage")}
      isMeOwner={me?.role === "owner"}
      currentUserId={me?.id ?? ""}
    />
  );
}

function RoleDetailEditor({
  role,
  allRoles,
  domains,
  users,
  activeTab,
  canManage,
  isMeOwner,
  currentUserId,
}: {
  role: RoleView;
  allRoles: readonly RoleView[];
  domains: ReturnType<typeof resolveDomains>;
  users: readonly UserView[];
  activeTab: RoleDetailTab;
  canManage: boolean;
  isMeOwner: boolean;
  currentUserId: string;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const isMobile = useIsMobile();

  const isOwnerRole = role.isSystem && role.slug === "owner";
  const isReadOnly = !canManage || isOwnerRole;

  const initialLevels = deriveDomainLevels(role.permissions, domains);
  const [name, setName] = useState(role.name);
  const [description, setDescription] = useState(role.description);
  const [levels, setLevels] = useState<RoleDomainLevelMap>(initialLevels);

  const [memberSearch, setMemberSearch] = useState("");
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignSearch, setAssignSearch] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [fallbackRoleId, setFallbackRoleId] = useState("");
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferTargetId, setTransferTargetId] = useState("");
  const [transferNextRoleId, setTransferNextRoleId] = useState("");
  const [infoSheetOpen, setInfoSheetOpen] = useState(false);
  const infoSheetRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = infoSheetRef.current;
    if (!dialog) return;
    if (infoSheetOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [infoSheetOpen]);

  const memberIdSet = new Set(role.memberIds);
  const assignedMembers = users.filter((u) => memberIdSet.has(u.id));
  const q = memberSearch.trim().toLowerCase();
  const visibleMembers = q
    ? assignedMembers.filter(
        (m) =>
          m.displayName.toLowerCase().includes(q) ||
          m.email.toLowerCase().includes(q),
      )
    : assignedMembers;

  const assignQuery = assignSearch.trim().toLowerCase();
  const assignableUsers = users.filter((u) => {
    if (!u.isActive || memberIdSet.has(u.id)) return false;
    if (!assignQuery) return true;
    return (
      u.displayName.toLowerCase().includes(assignQuery) ||
      u.email.toLowerCase().includes(assignQuery)
    );
  });

  const enabledDomainCount = domains.filter((d) => levels[d.id] !== "none").length;
  const isDirty =
    !isReadOnly &&
    (name !== role.name ||
      description !== role.description ||
      domains.some((d) => levels[d.id] !== initialLevels[d.id]));

  const ownerRole = allRoles.find((r) => r.isSystem && r.slug === "owner");
  const ownerMemberIdSet = new Set(ownerRole?.memberIds ?? []);
  const activeOwnerIds = new Set(
    users.filter((u) => u.isActive && ownerMemberIdSet.has(u.id)).map((u) => u.id),
  );
  const isSoleActiveOwner = (userId: string) =>
    activeOwnerIds.size <= 1 && activeOwnerIds.has(userId);

  const transferCandidates = users.filter(
    (u) => u.isActive && u.id !== currentUserId && !ownerMemberIdSet.has(u.id),
  );
  const transferNextRoleOptions = allRoles.filter((r) => !(r.isSystem && r.slug === "owner"));
  const resolvedTransferTargetId = transferTargetId || transferCandidates[0]?.id || "";
  const resolvedTransferNextRoleId =
    transferNextRoleId ||
    transferNextRoleOptions.find((r) => r.isSystem && r.slug === "admin")?.id ||
    transferNextRoleOptions[0]?.id ||
    "";

  const fallbackOptions = allRoles.filter(
    (r) => r.id !== role.id && !(r.isSystem && r.slug === "owner"),
  );
  const defaultMemberRole = fallbackOptions.find((r) => r.isSystem && r.slug === "member");
  const resolvedFallbackId = fallbackRoleId || defaultMemberRole?.id || fallbackOptions[0]?.id || "";

  const saveMutation = useMutation({
    mutationFn: () => {
      const permissions = buildPermissionsFromDomainLevels(levels, domains);
      return coworkApi.roles.update(role.id, {
        name: name.trim() || role.name,
        description: description.trim(),
        permissions,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.roles });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.users });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.me });
      toast.show({ title: "변경 사항을 저장했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "저장에 실패했어요.",
        color: "danger",
      });
    },
  });

  const membersMutation = useMutation({
    mutationFn: (nextIds: string[]) => coworkApi.roles.replaceMembers(role.id, nextIds),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.roles });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.users });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.me });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "멤버 변경에 실패했어요.",
        color: "danger",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () =>
      coworkApi.roles.remove(role.id, role.memberCount > 0 ? resolvedFallbackId : undefined),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.roles });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.users });
      toast.show({ title: "역할을 삭제했어요.", color: "success" });
      setDeleteOpen(false);
      void navigate({ to: "/admin/roles" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "역할 삭제에 실패했어요.",
        color: "danger",
      });
    },
  });

  const transferMutation = useMutation({
    mutationFn: () =>
      coworkApi.roles.transferOwnership({
        targetUserId: resolvedTransferTargetId,
        previousOwnerNextRoleId: resolvedTransferNextRoleId || undefined,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.roles });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.users });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.me });
      setTransferOpen(false);
      toast.show({ title: "소유자 권한을 이전했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "소유자 이전에 실패했어요.",
        color: "danger",
      });
    },
  });

  const switchTab = (next: RoleDetailTab) => {
    void navigate({
      to: "/admin/roles/$roleId",
      params: { roleId: role.publicId ?? role.id },
      search: next === "members" ? { tab: "members" } : {},
      replace: true,
    });
  };

  const badgeText = isOwnerRole ? "기본 · 잠금" : role.isSystem ? "기본" : "커스텀";
  const badgeCls = isOwnerRole
    ? "bg-neutral-quiet text-normal"
    : role.isSystem
      ? "bg-surface-lowered text-quiet"
      : "bg-info-quiet text-info-on-quiet";

  const tabsBar = (mobile: boolean) => (
    <div
      role="tablist"
      aria-label="역할 상세 탭"
      className={`${mobile ? "px-5" : "px-10"} border-b border-surface flex items-center gap-5 shrink-0`}
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "permissions"}
        onClick={() => switchTab("permissions")}
        className={`inline-flex items-center gap-1.5 py-2.5 -mb-px border-b-2 text-[13.5px] font-medium transition-colors ${
          activeTab === "permissions"
            ? "border-brand text-normal"
            : "border-transparent text-quiet hover:text-normal"
        }`}
      >
        <Icon
          name="shield-lock"
          variant={activeTab === "permissions" ? "duotone" : "linear"}
          size={15}
        />
        <span>권한</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "members"}
        onClick={() => switchTab("members")}
        className={`inline-flex items-center gap-1.5 py-2.5 -mb-px border-b-2 text-[13.5px] font-medium transition-colors ${
          activeTab === "members"
            ? "border-brand text-normal"
            : "border-transparent text-quiet hover:text-normal"
        }`}
      >
        <Icon
          name="users"
          variant={activeTab === "members" ? "duotone" : "linear"}
          size={15}
        />
        <span>멤버</span>
        <span className="text-[11.5px] text-quiet tabular-nums">{role.memberCount}</span>
      </button>
    </div>
  );

  return (
    <div className="cowork-v2-page">
      {/* 데스크톱 헤더 */}
      <header className="hidden md:flex px-10 pt-8 pb-4 flex-col gap-3 shrink-0">
        <Link
          to="/admin/roles"
          className="inline-flex items-center gap-1 self-start text-[12px] leading-4 font-medium text-quiet hover:text-normal transition-colors"
        >
          <Icon name="arrow-left" size={13} />
          <span>역할</span>
        </Link>
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <RoleHeaderBadge role={role} />
            <div className="flex flex-col min-w-0 gap-0.5">
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="text-[20px] leading-6 font-semibold tracking-[-0.025em] text-normal truncate">
                  {name || role.name}
                </h1>
                <span className="inline-flex items-center h-[20px] px-1.5 rounded-selector bg-surface-lowered font-mono text-[11px] leading-4 text-quiet shrink-0">
                  {role.slug}
                </span>
              </div>
              <span className="text-[12.5px] leading-4 text-quiet tabular-nums">
                {domains.length}개 영역 중 {enabledDomainCount}개 허용 · 배정 멤버 {role.memberCount}명
              </span>
            </div>
          </div>
          <span
            className={`inline-flex items-center h-[22px] px-2 rounded-selector text-[11.5px] font-medium shrink-0 ${badgeCls}`}
          >
            {badgeText}
          </span>
        </div>
      </header>

      {/* 모바일 텔레그램식 중앙 대형 헤더 */}
      <header className="cowork-mobile-bar md:hidden" data-hero="">
        <div className="cowork-mobile-bar-left">
          <Link to="/admin/roles" aria-label="역할 목록" className="cowork-liquid-glass-btn shrink-0">
            <Icon name="arrow-left" size={18} />
          </Link>
        </div>
      </header>

      <div className="md:hidden pt-12 pb-4 px-5 flex flex-col items-center text-center gap-2">
        <RoleHeaderBadge role={role} large />
        <h1 className="text-[20px] leading-6 font-semibold tracking-[-0.025em] text-normal">
          {name || role.name}
        </h1>
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[12px] text-quiet bg-surface-lowered px-2 py-0.5 rounded-selector">
            {role.slug}
          </span>
          <span className={`text-[11px] px-2 py-0.5 rounded-selector font-medium ${badgeCls}`}>
            {badgeText}
          </span>
        </div>
        <span className="text-[12.5px] text-quiet tabular-nums">
          {domains.length}개 영역 중 {enabledDomainCount}개 허용 · 배정 멤버 {role.memberCount}명
        </span>
      </div>

      {tabsBar(isMobile)}

      {activeTab === "permissions" ? (
        <div className="px-5 md:px-10 pt-5 pb-28 flex flex-col gap-5">
          <section aria-label="기본 정보" className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <label className="flex flex-col gap-1.5 min-w-0">
              <span className="text-[12.5px] md:text-[13px] font-medium text-normal">역할 이름</span>
              <TextField
                type="text"
                value={name}
                readOnly={isReadOnly}
                onChange={(e) => setName(e.target.value)}
                className={isReadOnly ? "text-quiet cursor-default" : undefined}
              />
            </label>
            <div className="flex flex-col gap-1.5 min-w-0">
              <span className="text-[12.5px] md:text-[13px] font-medium text-normal">슬러그</span>
              <TextField
                type="text"
                aria-label="슬러그"
                value={role.slug}
                readOnly
                className="font-mono text-quiet cursor-default"
              />
            </div>
            <label className="flex flex-col gap-1.5 md:col-span-2 min-w-0">
              <span className="text-[12.5px] md:text-[13px] font-medium text-normal">설명</span>
              <TextField
                type="text"
                value={description}
                readOnly={isReadOnly}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="이 역할이 맡는 범위를 짧게 적어 주세요."
                className={isReadOnly ? "text-quiet cursor-default" : undefined}
              />
            </label>
          </section>

          <section aria-label="영역별 권한 수준" className="border-t border-surface pt-4 flex flex-col">
            <div className="flex items-center justify-between gap-2 pb-1.5">
              <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
                영역별 권한 수준
              </h2>
              <span className="hidden md:inline text-[11.5px] text-quiet">
                상위 단계는 하위 조회 권한을 자동 포함해요
              </span>
            </div>

            {domains.map((domain, idx) => {
              const activeLevelId = levels[domain.id] ?? domain.levels[0]?.id ?? "none";
              const activeLv = domain.levels.find((l) => l.id === activeLevelId) ?? domain.levels[0];
              const isLast = idx === domains.length - 1;
              return (
                <div
                  key={domain.id}
                  className={`py-3.5 ${isLast ? "" : "border-b border-surface/75"} flex flex-col md:flex-row md:items-center justify-between gap-2.5 md:gap-5`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className="w-9 h-9 rounded-[9px] bg-surface-lowered inline-flex items-center justify-center shrink-0">
                      <Icon name={resolveDomainIcon(domain.icon)} size={17} className="text-quiet" />
                    </span>
                    <div className="flex flex-col min-w-0 gap-0.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[13.5px] font-medium text-normal truncate">
                          {domain.label}
                        </span>
                        <span className="font-mono text-[10.5px] text-quiet truncate">
                          {activeLv && activeLv.keys.length > 0
                            ? activeLv.keys[activeLv.keys.length - 1]
                            : "미허용"}
                        </span>
                      </div>
                      <span className="text-[12px] leading-4 text-quiet truncate">
                        {domain.description}
                      </span>
                    </div>
                  </div>

                  <SegmentedControl
                    label={`${domain.label} 권한 수준`}
                    size="m"
                    fit={isMobile ? "equal" : "content"}
                    disabled={isReadOnly}
                    value={activeLevelId}
                    onValueChange={(next) =>
                      setLevels((prev) => ({
                        ...prev,
                        [domain.id as PermissionDomainId]: next,
                      }))
                    }
                    options={domain.levels.map((lv) => ({
                      value: lv.id,
                      label: lv.label,
                    }))}
                    style={isMobile ? { width: "100%" } : undefined}
                  />
                </div>
              );
            })}
          </section>

          {!role.isSystem && canManage ? (
            <section
              aria-label="위험 작업"
              className="border-t border-surface pt-5 flex flex-col md:flex-row md:items-center justify-between gap-2.5 md:gap-6"
            >
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[13px] font-medium text-normal">역할 삭제</span>
                <span className="text-[12px] leading-4 text-quiet break-keep">
                  {role.memberCount > 0
                    ? `삭제하면 배정된 멤버 ${role.memberCount}명은 선택한 기본 역할로 안전하게 전환돼요.`
                    : "삭제한 역할은 되돌릴 수 없어요."}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFallbackRoleId("");
                  setDeleteOpen(true);
                }}
                className="w-full md:w-auto inline-flex items-center justify-center h-10 md:h-9 px-3.5 rounded-field bg-danger-quiet text-danger-on-quiet hover:opacity-90 text-[13px] font-medium transition-opacity shrink-0"
              >
                역할 삭제
              </button>
            </section>
          ) : null}
        </div>
      ) : (
        /* 멤버 탭 (상단 알러트 박스 대신 (i) 인포 팝오버 / 모바일 바텀시트) */
        <div className="px-5 md:px-10 pt-5 pb-14 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              {isMobile ? (
                <>
                  <span className="text-[12.5px] font-medium text-quiet tabular-nums">
                    배정 멤버 {role.memberCount}명
                  </span>
                  <button
                    type="button"
                    aria-label="역할 배정 안내"
                    onClick={() => setInfoSheetOpen(true)}
                    className="w-9 h-9 rounded-selector inline-flex items-center justify-center text-quiet hover:text-normal active:bg-surface-lowered"
                  >
                    <Icon name="info" size={16} />
                  </button>
                </>
              ) : (
                <>
                  <div className="w-[220px] shrink-0">
                    <TextField
                      type="text"
                      aria-label="멤버 검색"
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      placeholder="멤버 검색"
                      className="h-9"
                      start={<Icon name="search" size={16} className="text-quiet" />}
                      end={
                        memberSearch ? (
                          <button
                            type="button"
                            aria-label="검색어 지우기"
                            onClick={() => setMemberSearch("")}
                            className="w-6 h-6 rounded-selector inline-flex items-center justify-center text-quiet hover:text-normal hover:bg-surface-hover active:bg-surface-active"
                          >
                            <Icon name="close" size={13} />
                          </button>
                        ) : undefined
                      }
                    />
                  </div>
                  <button
                    type="button"
                    popoverTarget="role-member-info-popover"
                    aria-label="역할 배정 안내"
                    className="w-8 h-8 rounded-selector inline-flex items-center justify-center text-quiet hover:text-normal hover:bg-surface-hover active:bg-surface-active transition-colors shrink-0"
                  >
                    <Icon name="info" size={16} />
                  </button>
                  <Popover
                    id="role-member-info-popover"
                    label="역할 배정 안내"
                    placement="bottom"
                  >
                    <div className="w-[260px] p-1">
                      <p className="text-[12.5px] font-semibold text-normal">
                        {isOwnerRole ? "소유자 보호 정책" : "1인 1역할 정책"}
                      </p>
                      <p className="mt-1 text-[12px] leading-[1.5] text-quiet break-keep">
                        {isOwnerRole ? (
                          "워크스페이스에는 최소 1명의 활성 소유자가 필요해요. 다른 활성 멤버에게 소유자 권한을 안전하게 이전할 수 있어요."
                        ) : (
                          <>
                            한 멤버는 1개의 역할만 가져요. 여기서 해제하면 기본{" "}
                            <span className="font-medium text-normal">멤버</span> 역할로 전환돼요.
                          </>
                        )}
                      </p>
                    </div>
                  </Popover>
                </>
              )}
            </div>

            {isOwnerRole && isMeOwner ? (
              <button
                type="button"
                onClick={() => {
                  setTransferTargetId("");
                  setTransferNextRoleId("");
                  setTransferOpen(true);
                }}
                className="cowork-btn-secondary h-9 px-2.5 md:px-3 shrink-0"
              >
                <Icon name="refresh" size={14} />
                <span>소유자 이전</span>
              </button>
            ) : canManage && !isOwnerRole ? (
              <button
                type="button"
                onClick={() => {
                  setAssignSearch("");
                  setAssignOpen(true);
                }}
                className="cowork-btn-secondary h-9 px-2.5 md:px-3 shrink-0"
              >
                <Icon name="plus" size={14} />
                <span className="md:hidden">배정</span>
                <span className="hidden md:inline">멤버 배정</span>
              </button>
            ) : null}
          </div>

          {visibleMembers.length === 0 ? (
            <p className="py-10 text-center text-[13.5px] text-quiet">
              {memberSearch.trim() ? "일치하는 멤버가 없어요." : "배정된 멤버가 없어요."}
            </p>
          ) : (
            <>
              <div className="hidden md:block -mx-3.5">
                <table className="cowork-table" aria-label="배정 멤버 목록">
                  <thead>
                    <tr>
                      <th className="w-[46%]">멤버</th>
                      <th className="w-[30%]">팀</th>
                      <th className="w-[24%] text-right">
                        <span className="sr-only">동작</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleMembers.map((member) => {
                      const firstTeam = member.teams?.[0];
                      return (
                        <tr key={member.id}>
                          <td>
                            <div className="flex items-center gap-3 min-w-0">
                              <UserAvatar
                                seed={member.id}
                                member={member.avatarMember}
                                avatarStyle={member.avatarStyle}
                                bgColor={member.avatarBgColor}
                                avatarUrl={member.avatarUrl}
                                dominantColor={member.avatarDominantColor}
                                size={32}
                              />
                              <div className="flex flex-col min-w-0">
                                <span className="text-[13.5px] font-semibold text-normal truncate">
                                  {member.displayName}
                                </span>
                                <span className="text-[12px] text-quiet truncate">
                                  {member.email}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td>
                            {firstTeam ? (
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[13px] text-normal truncate">
                                  {firstTeam.name}
                                </span>
                                <span className="inline-flex items-center h-[20px] px-1.5 rounded-selector bg-surface-lowered font-mono text-[11px] text-quiet shrink-0">
                                  @{firstTeam.slug}
                                </span>
                              </div>
                            ) : (
                              <span className="text-[12.5px] text-quiet">미지정</span>
                            )}
                          </td>
                          <td className="text-right">
                            {canManage && !isOwnerRole && !(role.isSystem && role.slug === "member") ? (
                              <button
                                type="button"
                                disabled={membersMutation.isPending}
                                onClick={() => {
                                  const nextIds = role.memberIds.filter((id) => id !== member.id);
                                  membersMutation.mutate(nextIds, {
                                    onSuccess: () =>
                                      toast.show({
                                        title: `${member.displayName}님을 '멤버' 역할로 전환했어요.`,
                                        color: "success",
                                      }),
                                  });
                                }}
                                className="inline-flex items-center h-8 px-2.5 rounded-field text-quiet hover:text-normal hover:bg-surface-hover active:bg-surface-active text-[12px] font-medium transition-colors"
                              >
                                멤버로 전환
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <ul className="md:hidden -mx-5 flex flex-col">
                {visibleMembers.map((member, idx) => (
                  <li key={member.id}>
                    <div className="px-5 py-3.5 flex items-center gap-3">
                      <UserAvatar
                        seed={member.id}
                        member={member.avatarMember}
                        avatarStyle={member.avatarStyle}
                        bgColor={member.avatarBgColor}
                        avatarUrl={member.avatarUrl}
                        dominantColor={member.avatarDominantColor}
                        size={36}
                      />
                      <div className="flex flex-col min-w-0 flex-1 gap-0.5">
                        <span className="text-[14px] font-semibold text-normal truncate">
                          {member.displayName}
                        </span>
                        <span className="text-[12px] text-quiet truncate">{member.email}</span>
                      </div>
                      {canManage && !isOwnerRole && !(role.isSystem && role.slug === "member") ? (
                        <button
                          type="button"
                          disabled={membersMutation.isPending}
                          onClick={() => {
                            const nextIds = role.memberIds.filter((id) => id !== member.id);
                            membersMutation.mutate(nextIds);
                          }}
                          className="h-9 px-2.5 rounded-selector bg-surface-lowered hover:bg-surface-hover hover:text-normal active:bg-surface-active text-[11.5px] font-medium text-quiet transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                        >
                          전환
                        </button>
                      ) : null}
                    </div>
                    {idx < visibleMembers.length - 1 ? (
                      <div className="ml-[68px] mr-5 h-px bg-surface/75" />
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      <DirtyActionBar
        dirty={isDirty}
        saving={saveMutation.isPending}
        onReset={() => {
          setName(role.name);
          setDescription(role.description);
          setLevels(initialLevels);
        }}
        onSave={() => saveMutation.mutate()}
      />

      {/* 멤버 배정 (데스크톱 모달 / 모바일 풀페이지) */}
      <ResponsiveFormDialog
        id="cowork-role-assign-modal"
        open={assignOpen}
        label="멤버 배정"
        onClose={() => setAssignOpen(false)}
      >
        <div className={isMobile ? "flex flex-col flex-1 min-h-0" : "flex flex-col"}>
          {isMobile ? (
            <header className="cowork-mobile-bar border-b border-surface/70">
              <div className="cowork-mobile-bar-left min-w-0">
                <button
                  type="button"
                  aria-label="닫기"
                  onClick={() => setAssignOpen(false)}
                  className="cowork-liquid-glass-btn shrink-0"
                >
                  <Icon name="arrow-left" size={18} />
                </button>
                <h2 className="text-[17px] leading-6 font-semibold text-normal truncate">
                  멤버 배정
                </h2>
              </div>
            </header>
          ) : (
            <header className="pb-3 flex items-center justify-between gap-4">
              <h2 className="text-[18px] leading-6 font-semibold text-normal">멤버 배정</h2>
              <button
                type="button"
                aria-label="닫기"
                onClick={() => setAssignOpen(false)}
                className="w-8 h-8 rounded-selector bg-surface-lowered text-quiet hover:text-normal inline-flex items-center justify-center"
              >
                <Icon name="close" size={16} />
              </button>
            </header>
          )}

          <div
            className={
              isMobile
                ? "flex-1 overflow-y-auto px-5 pt-[72px] pb-6 flex flex-col gap-3"
                : "flex flex-col gap-3 max-h-[380px] overflow-y-auto"
            }
          >
            <div className="shrink-0">
              <TextField
                type="text"
                aria-label="이름 또는 이메일 검색"
                value={assignSearch}
                onChange={(e) => setAssignSearch(e.target.value)}
                placeholder="이름 또는 이메일 검색"
                start={<Icon name="search" size={16} className="text-quiet" />}
                autoFocus={!isMobile}
              />
            </div>

            {assignableUsers.length === 0 ? (
              <p className="py-8 text-center text-[13px] text-quiet">
                배정 가능한 멤버가 없어요.
              </p>
            ) : (
              <ul className="flex flex-col">
                {assignableUsers.map((u) => {
                  const soleOwnerBlocked = isSoleActiveOwner(u.id);
                  const ownerProtected = !isMeOwner && ownerMemberIdSet.has(u.id);
                  const assignBlocked = soleOwnerBlocked || ownerProtected;
                  return (
                  <li key={u.id} className="flex items-center justify-between gap-3 py-2.5 border-b border-surface/70 last:border-b-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <UserAvatar
                        seed={u.id}
                        member={u.avatarMember}
                        avatarStyle={u.avatarStyle}
                        bgColor={u.avatarBgColor}
                        avatarUrl={u.avatarUrl}
                        dominantColor={u.avatarDominantColor}
                        size={32}
                      />
                      <div className="flex flex-col min-w-0">
                        <span className="text-[13.5px] font-medium text-normal truncate">
                          {u.displayName}
                        </span>
                        <span className="text-[11.5px] text-quiet truncate">{u.email}</span>
                        {soleOwnerBlocked ? (
                          <span className="text-[11px] text-warning-on-quiet truncate">
                            유일한 소유자 · 소유자 이전 후 변경 가능
                          </span>
                        ) : ownerProtected ? (
                          <span className="text-[11px] text-quiet truncate">
                            소유자 역할은 소유자만 변경 가능
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={membersMutation.isPending || assignBlocked}
                      onClick={() => {
                        const nextIds = Array.from(new Set([...role.memberIds, u.id]));
                        membersMutation.mutate(nextIds, {
                          onSuccess: () => {
                            toast.show({
                              title: `${u.displayName}님에게 '${role.name}' 역할을 부여했어요.`,
                              color: "success",
                            });
                          },
                        });
                      }}
                      className="cowork-btn-secondary h-8 px-3 shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {assignBlocked ? "이동 불가" : "배정"}
                    </button>
                  </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </ResponsiveFormDialog>

      {/* 모바일 (i) 인포 시트 */}
      <BottomSheet
        id="role-member-info-sheet"
        ref={infoSheetRef}
        label="역할 배정 안내"
        onClose={() => setInfoSheetOpen(false)}
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[16px] leading-5 font-semibold text-normal">
              {isOwnerRole ? "소유자 보호 정책" : "1인 1역할 정책"}
            </h2>
            <button
              type="button"
              aria-label="닫기"
              onClick={() => setInfoSheetOpen(false)}
              className="w-8 h-8 rounded-selector bg-surface-lowered hover:bg-surface-hover hover:text-normal active:bg-surface-active text-quiet inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <Icon name="close" size={16} />
            </button>
          </div>
          <p className="text-[13.5px] leading-[1.55] text-quiet break-keep">
            {isOwnerRole ? (
              "워크스페이스에는 최소 1명의 활성 소유자가 필요해요. 다른 활성 멤버에게 소유자 권한을 안전하게 이전할 수 있어요."
            ) : (
              <>
                한 멤버는 1개의 역할만 가져요. 여기서 해제하면 기본{" "}
                <span className="font-medium text-normal">멤버</span> 역할로 전환돼요.
              </>
            )}
          </p>
          <button
            type="button"
            onClick={() => setInfoSheetOpen(false)}
            className="mt-1 h-11 w-full rounded-field bg-brand hover:opacity-90 active:opacity-80 text-brand-on-loud text-[13.5px] font-medium transition-opacity cursor-pointer"
          >
            확인
          </button>
        </div>
      </BottomSheet>

      <DestructiveConfirmDialog
        open={deleteOpen}
        title="역할을 삭제할까요?"
        summary={
          <div className="rounded-field bg-surface-lowered px-3.5 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <RoleHeaderBadge role={role} />
              <div className="flex flex-col min-w-0">
                <span className="text-[14px] font-semibold text-normal truncate">{role.name}</span>
                <span className="font-mono text-[11.5px] text-quiet truncate">{role.slug}</span>
              </div>
            </div>
            <span className="text-[11px] leading-4 px-2 py-0.5 rounded-selector bg-surface border border-surface text-quiet shrink-0 tabular-nums">
              멤버 {role.memberCount}명
            </span>
          </div>
        }
        description={
          role.memberCount > 0
            ? `삭제한 역할은 되돌릴 수 없어요. 현재 배정된 멤버 ${role.memberCount}명을 전환할 역할을 먼저 선택해 주세요.`
            : "삭제한 역할은 되돌릴 수 없어요."
        }
        extraField={
          role.memberCount > 0 ? (
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-normal">
                기존 멤버 {role.memberCount}명 전환 역할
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
        onConfirm={() => deleteMutation.mutate()}
        onClose={() => setDeleteOpen(false)}
      />

      <DestructiveConfirmDialog
        open={transferOpen}
        title="소유자 권한을 이전할까요?"
        description={
          transferCandidates.length === 0
            ? "소유자를 이전할 다른 활성 멤버가 없어요. 먼저 멤버 메뉴에서 팀원을 초대해 활성화한 뒤 다시 시도해 주세요."
            : "선택한 멤버에게 소유자 권한을 즉시 넘기고, 내 역할은 아래에서 고른 역할로 전환돼요. 이전 후에는 새 소유자만 소유자 권한을 다시 부여할 수 있어요."
        }
        extraField={
          transferCandidates.length > 0 ? (
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium text-normal">새 소유자</span>
                <Select
                  value={resolvedTransferTargetId}
                  onChange={(e) => setTransferTargetId(e.target.value)}
                >
                  {transferCandidates.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.displayName} ({u.email})
                    </option>
                  ))}
                </Select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium text-normal">이전 후 내 역할</span>
                <Select
                  value={resolvedTransferNextRoleId}
                  onChange={(e) => setTransferNextRoleId(e.target.value)}
                >
                  {transferNextRoleOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.name}
                      {opt.isSystem ? " (기본)" : ""}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
          ) : null
        }
        confirmWord="이전"
        confirmLabel="소유자 이전"
        confirmDisabled={transferCandidates.length === 0 || !resolvedTransferTargetId}
        busy={transferMutation.isPending}
        onConfirm={() => transferMutation.mutate()}
        onClose={() => setTransferOpen(false)}
      />
    </div>
  );
}
