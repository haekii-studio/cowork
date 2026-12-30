import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Spinner, useToast } from "@haekii-studio/ui-react";
import { AdminMemberInviteModal } from "@/features/admin/admin-member-invite-modal";
import { ProfileCard, type ProfileCardProfile } from "@/features/profile-card";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type { UserInvitationView, UserRole, UserView } from "@/shared/api/types";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { DestructiveConfirmDialog } from "@/shared/ui/destructive-confirm-dialog";
import { Icon } from "@/shared/ui/icon";
import { UserAvatar } from "@/shared/ui/user-avatar";

type StatusFilter = "all" | "active" | "invited";
type SortKey = "name" | "team" | "role" | "status";
type SortDir = "asc" | "desc" | "none";

interface UnifiedMemberRow {
  kind: "member" | "invite";
  id: string;
  publicId?: string;
  seed: string;
  displayName: string;
  email: string;
  teamName: string;
  roleLabel: string;
  roleRank: number;
  status: "active" | "invited" | "inactive";
  order: number;
  user?: UserView;
  invitation?: UserInvitationView;
}

const SORT_LABELS: Record<SortKey, string> = {
  name: "이름",
  team: "팀",
  role: "역할",
  status: "상태",
};

const SORT_CYCLE_KEYS: readonly SortKey[] = ["name", "team", "role", "status"];

function getRoleMeta(user: UserView): { label: string; rank: number; badgeTone: "owner" | "admin" | "member" } {
  const firstRole = user.roles?.[0];
  if (user.role === "owner" || firstRole?.slug === "owner") {
    return { label: firstRole?.name ?? "소유자", rank: 1, badgeTone: "owner" };
  }
  if (user.role === "admin" || firstRole?.slug === "admin") {
    return { label: firstRole?.name ?? "관리자", rank: 2, badgeTone: "admin" };
  }
  return { label: firstRole?.name ?? "멤버", rank: 3, badgeTone: "member" };
}

function getInviteRoleMeta(role: UserRole): { label: string; rank: number } {
  if (role === "owner") return { label: "소유자", rank: 1 };
  if (role === "admin") return { label: "관리자", rank: 2 };
  return { label: "멤버", rank: 3 };
}

export const Route = createFileRoute("/_app/admin/members")({
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.users,
        queryFn: () => coworkApi.auth.listUsers(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.invitations,
        queryFn: () => coworkApi.invitations.list(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.roles,
        queryFn: () => coworkApi.roles.list(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.teams,
        queryFn: () => coworkApi.teams.list(),
      }),
    ]),
  component: AdminMembersPage,
});

/**
 * 4 / 4-M / 4-S0 / 4-S0M. 관리자 · 워크스페이스 · 멤버 (/admin/members).
 * - 오픈 캔버스 .cowork-table (비호버 직선 보더, 호버 시에만 8px 라운드).
 * - 단일 컬럼 3단계 순환 정렬(asc ↑ -> desc ↓ -> none ↕, 정렬 초기화 버튼 미표시).
 * - 문서(브라우저 끝) 스크롤 사용: 내부 overflow-y-auto 없음.
 */
function AdminMembersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [nowMs] = useState(() => Date.now());
  const [searchText, setSearchText] = useState("");
  const debouncedSearch = useDebouncedValue(searchText, 120);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey | "">("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<UnifiedMemberRow | null>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);

  const meQuery = useQuery(meQueryOptions());
  const usersQuery = useQuery({
    queryKey: coworkQueryKeys.users,
    queryFn: () => coworkApi.auth.listUsers(),
  });
  const invitationsQuery = useQuery({
    queryKey: coworkQueryKeys.invitations,
    queryFn: () => coworkApi.invitations.list(),
  });
  const rolesQuery = useQuery({
    queryKey: coworkQueryKeys.roles,
    queryFn: () => coworkApi.roles.list(),
  });
  const teamsQuery = useQuery({
    queryKey: coworkQueryKeys.teams,
    queryFn: () => coworkApi.teams.list(),
  });

  useEffect(() => {
    if (!openMenuId) return;
    const onWindowClick = () => setOpenMenuId(null);
    window.addEventListener("click", onWindowClick);
    return () => window.removeEventListener("click", onWindowClick);
  }, [openMenuId]);

  const users = useMemo(() => usersQuery.data ?? [], [usersQuery.data]);
  const invitations = useMemo(() => invitationsQuery.data ?? [], [invitationsQuery.data]);
  const roles = useMemo(() => rolesQuery.data ?? [], [rolesQuery.data]);
  const teams = useMemo(() => teamsQuery.data?.items ?? [], [teamsQuery.data?.items]);
  const teamNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of teams) map.set(t.id, t.name);
    return map;
  }, [teams]);

  const pendingInvitations = useMemo(
    () =>
      invitations.filter(
        (i) => !i.acceptedAt && !i.revokedAt && new Date(i.expiresAt).getTime() > nowMs,
      ),
    [invitations, nowMs],
  );

  const unifiedRows = useMemo<UnifiedMemberRow[]>(() => {
    const memberRows: UnifiedMemberRow[] = users.map((u, idx) => {
      const meta = getRoleMeta(u);
      const primaryTeam =
        (u.teams ?? []).find((t) => t.isPrimary)?.name ??
        (u.teams ?? [])[0]?.name ??
        "미지정";
      return {
        kind: "member",
        id: u.id,
        publicId: u.publicId,
        seed: u.id,
        displayName: u.displayName,
        email: u.email,
        teamName: primaryTeam,
        roleLabel: meta.label,
        roleRank: meta.rank,
        status: u.isActive ? "active" : "inactive",
        order: idx,
        user: u,
      };
    });

    const inviteRows: UnifiedMemberRow[] = pendingInvitations.map((inv, idx) => {
      const meta = getInviteRoleMeta(inv.role);
      const localPart = inv.email.split("@")[0] ?? inv.email;
      const teamHintId = inv.teamId ?? "";
      const teamHintName = (teamHintId && teamNameById.get(teamHintId)) || "미지정";
      return {
        kind: "invite",
        id: inv.id,
        seed: inv.email,
        displayName: localPart,
        email: inv.email,
        teamName: teamHintName,
        roleLabel: meta.label,
        roleRank: meta.rank,
        status: "invited",
        order: users.length + idx,
        invitation: inv,
      };
    });

    return [...memberRows, ...inviteRows];
  }, [users, pendingInvitations, teamNameById]);

  const visibleRows = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const filtered = unifiedRows.filter((row) => {
      if (statusFilter === "active" && row.status !== "active") return false;
      if (statusFilter === "invited" && row.status !== "invited") return false;
      if (!q) return true;
      const haystack = `${row.displayName} ${row.email} ${row.teamName} ${row.roleLabel}`.toLowerCase();
      return haystack.includes(q);
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sortDir === "none" || !sortKey) {
        return a.order - b.order;
      }
      let cmp = 0;
      if (sortKey === "name") {
        cmp = a.displayName.localeCompare(b.displayName, "ko");
      } else if (sortKey === "team") {
        cmp = a.teamName.localeCompare(b.teamName, "ko");
      } else if (sortKey === "role") {
        cmp = a.roleRank - b.roleRank;
      } else if (sortKey === "status") {
        const rank = (s: UnifiedMemberRow["status"]) =>
          s === "active" ? 1 : s === "invited" ? 2 : 3;
        cmp = rank(a.status) - rank(b.status);
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
    return sorted;
  }, [unifiedRows, debouncedSearch, statusFilter, sortKey, sortDir]);

  const hasFilter = Boolean(searchText.trim()) || statusFilter !== "all";
  const mobileShowSearch = mobileSearchOpen || Boolean(searchText.trim());

  const handleSortHeaderClick = (key: SortKey) => {
    if (sortKey !== key) {
      setSortKey(key);
      setSortDir("asc");
    } else if (sortDir === "asc") {
      setSortDir("desc");
    } else if (sortDir === "desc") {
      setSortKey("");
      setSortDir("none");
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const handleMobileSortCycle = () => {
    if (!sortKey || sortDir === "none") {
      setSortKey("name");
      setSortDir("asc");
      return;
    }
    if (sortDir === "asc") {
      setSortDir("desc");
      return;
    }
    const nextIdx = (SORT_CYCLE_KEYS.indexOf(sortKey) + 1) % SORT_CYCLE_KEYS.length;
    setSortKey(SORT_CYCLE_KEYS[nextIdx]!);
    setSortDir("asc");
  };

  const removeMutation = useMutation({
    mutationFn: (userId: string) => coworkApi.auth.updateUserStatus(userId, false),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.users });
      setRemoveTarget(null);
      toast.show({ title: "멤버를 워크스페이스에서 탈퇴시켰어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "탈퇴 처리에 실패했어요.",
        color: "danger",
      });
    },
  });

  const reactivateMutation = useMutation({
    mutationFn: (userId: string) => coworkApi.auth.updateUserStatus(userId, true),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.users });
      toast.show({ title: "멤버를 다시 활성화했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "활성화에 실패했어요.",
        color: "danger",
      });
    },
  });

  const resendInviteMutation = useMutation({
    mutationFn: async (inv: UserInvitationView) => {
      const created = await coworkApi.invitations.create({
        email: inv.email,
        role: inv.role === "admin" ? "admin" : "member",
      });
      return created;
    },
    onSuccess: async (created) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.invitations });
      if (created.delivered) {
        toast.show({ title: `${created.invitation.email}로 초대 메일을 다시 보냈어요.`, color: "success" });
      } else {
        try {
          await navigator.clipboard.writeText(created.inviteUrl);
          toast.show({ title: "새 초대 링크를 복사했어요.", color: "success" });
        } catch {
          toast.show({ title: "새 초대 링크를 만들었어요.", color: "success" });
        }
      }
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "재전송에 실패했어요.",
        color: "danger",
      });
    },
  });

  const revokeInviteMutation = useMutation({
    mutationFn: (id: string) => coworkApi.invitations.revoke(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.invitations });
      toast.show({ title: "초대를 취소했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "초대 취소에 실패했어요.",
        color: "danger",
      });
    },
  });

  const startDmMutation = useMutation({
    mutationFn: (targetUserId: string) =>
      coworkApi.messaging.createOrOpenRoom({ kind: "dm", targetUserId }),
    onSuccess: async (room) => {
      await queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingRooms });
      await navigate({ to: "/messages/$roomId", params: { roomId: room.id } });
    },
    onError: (err) => {
      toast.show({
        title: "대화를 열지 못했어요",
        description: err instanceof Error ? err.message : undefined,
        color: "danger",
      });
    },
  });

  const buildRowProfile = (row: UnifiedMemberRow): ProfileCardProfile => {
    const primaryTeam = row.user?.teams?.find((t) => t.isPrimary) ?? row.user?.teams?.[0];
    const isSelf = row.kind === "member" && meQuery.data?.id === row.id;
    return {
      kind: "member",
      id: row.seed,
      name: row.displayName,
      email: row.email,
      title: row.user?.title || undefined,
      description: row.user?.note || undefined,
      roleLabel: row.roleLabel,
      roleColor: row.roleRank === 1 ? "brand" : "neutral",
      teamLabel: row.teamName !== "미지정" ? row.teamName : undefined,
      teamSlug: primaryTeam?.slug,
      status:
        row.status === "invited"
          ? "invited"
          : row.status === "inactive"
            ? "inactive"
            : (row.user?.presenceStatus ?? "offline"),
      statusMessage: row.user?.statusMessage || undefined,
      isSelf,
      avatarShape: row.user?.avatarMember,
      avatarColor: row.user?.avatarBgColor,
      avatarStyle: row.user?.avatarStyle,
      avatarUrl: row.user?.avatarUrl,
      avatarDominantColor: row.user?.avatarDominantColor,
    };
  };

  const renderSortHeader = (key: SortKey, widthClass: string) => {
    const active = sortKey === key && sortDir !== "none";
    const ariaSort = active
      ? sortDir === "asc"
        ? "ascending"
        : "descending"
      : "none";

    return (
      <th scope="col" aria-sort={ariaSort} className={widthClass}>
        <button
          type="button"
          onClick={() => handleSortHeaderClick(key)}
          className={
            active
              ? "inline-flex items-center gap-1 text-normal font-semibold hover:opacity-80 transition-colors"
              : "inline-flex items-center gap-1 text-quiet hover:text-normal transition-colors"
          }
        >
          <span>{SORT_LABELS[key]}</span>
          {active ? (
            <span className="inline-flex items-center justify-center w-3.5 h-3.5 text-normal" aria-hidden="true">
              <Icon name={sortDir === "asc" ? "chevron-up" : "chevron-down"} size={13} />
            </span>
          ) : (
            <span
              className="inline-flex flex-col items-center justify-center w-3.5 h-3.5 opacity-45"
              aria-hidden="true"
            >
              <span className="-mb-[3px] inline-flex">
                <Icon name="chevron-up" size={10} />
              </span>
              <span className="-mt-[3px] inline-flex">
                <Icon name="chevron-down" size={10} />
              </span>
            </span>
          )}
        </button>
      </th>
    );
  };

  const renderRoleBadge = (row: UnifiedMemberRow, compact = false) => {
    if (row.roleRank === 1) {
      return (
        <span
          className={`inline-flex text-[11px] leading-4 px-2 py-0.5 rounded-selector bg-brand-quiet text-normal font-medium whitespace-nowrap ${
            compact ? "px-1.5 shrink-0" : ""
          }`}
        >
          {row.roleLabel}
        </span>
      );
    }
    if (row.roleRank === 2) {
      return (
        <span
          className={`inline-flex text-[11px] leading-4 px-2 py-0.5 rounded-selector bg-surface-lowered text-normal font-medium whitespace-nowrap ${
            compact ? "px-1.5 shrink-0" : ""
          }`}
        >
          {row.roleLabel}
        </span>
      );
    }
    if (compact) return null;
    return <span className="text-[12px] font-medium text-quiet whitespace-nowrap">{row.roleLabel}</span>;
  };

  const resetFilters = () => {
    setSearchText("");
    setStatusFilter("all");
  };

  const emptyTitle = searchText.trim()
    ? `'${searchText.trim()}'에 맞는 멤버가 없어요`
    : "조건에 맞는 멤버가 없어요";

  return (
    <div className="cowork-v2-page">
      {/* 모바일 플로팅 헤더 (데스크톱 숨김) */}
      <header className="cowork-mobile-bar md:hidden">
        <div className="cowork-mobile-bar-left">
          <Link
            to="/admin"
            aria-label="설정 목록으로 돌아가기"
            className="cowork-liquid-glass-btn shrink-0"
          >
            <Icon name="arrow-left" size={18} />
          </Link>
          <h1 className="text-[18px] leading-6 tracking-[-0.025em] font-semibold text-normal pl-0.5">
            멤버
          </h1>
        </div>
        <div className="cowork-mobile-bar-right">
          {!mobileShowSearch ? (
            <button
              type="button"
              aria-label="멤버 검색"
              onClick={() => {
                setMobileSearchOpen(true);
                window.setTimeout(() => mobileSearchInputRef.current?.focus(), 0);
              }}
              className="cowork-liquid-glass-btn shrink-0"
            >
              <Icon name="search" size={17} />
            </button>
          ) : null}
          <button
            type="button"
            aria-label="멤버 초대"
            onClick={() => setInviteOpen(true)}
            className="cowork-liquid-primary-pill w-9 h-9 px-0 shrink-0"
          >
            <Icon name="plus" size={17} />
          </button>
        </div>
      </header>

      {/* 데스크톱 콘텐츠 래퍼 (브라우저 끝 스크롤) */}
      <div className="hidden md:flex flex-1 flex-col gap-5 px-10 pt-9 pb-14">
        <header className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-baseline gap-2">
              <h1 className="text-[22px] leading-7 font-semibold tracking-[-0.025em] text-normal">
                멤버
              </h1>
              <span className="text-[12px] font-medium text-quiet tabular-nums">
                {unifiedRows.length}명
              </span>
            </div>
            <p className="text-[13.5px] leading-5 text-quiet break-keep">
              워크스페이스 멤버를 초대하고 역할과 정보를 관리해요.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setInviteOpen(true)}
            className="cowork-liquid-primary-pill shrink-0"
          >
            <Icon name="plus" size={15} />
            <span>초대</span>
          </button>
        </header>

        <div className="flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <label className="relative w-[220px] shrink-0">
              <span className="inline-flex items-center justify-center w-4 h-4 text-quiet absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                <Icon name="search" size={16} />
              </span>
              <input
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="검색"
                aria-label="멤버 검색"
                className="cowork-input h-9 pl-9 pr-8 text-[13.5px]"
              />
              {searchText ? (
                <button
                  type="button"
                  aria-label="검색어 지우기"
                  onClick={() => setSearchText("")}
                  className="w-6 h-6 rounded-selector inline-flex items-center justify-center text-quiet hover:text-normal hover:bg-surface-hover active:bg-surface-active absolute right-1.5 top-1/2 -translate-y-1/2"
                >
                  <Icon name="close" size={13} />
                </button>
              ) : null}
            </label>

            <div role="group" aria-label="상태 필터" className="inline-flex items-center gap-1 shrink-0">
              {(
                [
                  { id: "all", label: "전체" },
                  { id: "active", label: "활성" },
                  { id: "invited", label: "대기" },
                ] as const
              ).map((opt) => {
                const active = statusFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(opt.id)}
                    className={
                      active
                        ? "h-8 px-3 rounded-full bg-neutral-quiet text-normal text-[12px] font-medium transition-colors"
                        : "h-8 px-3 rounded-full text-quiet hover:text-normal hover:bg-surface-hover active:bg-surface-active text-[12px] font-medium transition-colors"
                    }
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {hasFilter ? (
            <span className="text-[12px] font-medium text-quiet tabular-nums shrink-0">
              {visibleRows.length}명 표시
            </span>
          ) : null}
        </div>

        {usersQuery.isLoading ? (
          <div className="py-12 flex justify-center">
            <Spinner label="멤버 목록 불러오는 중" />
          </div>
        ) : (
          <div className="min-w-0">
            <table className="cowork-table" data-layout="fixed" aria-label="멤버 목록">
              <thead>
                <tr>
                  {renderSortHeader("name", "w-[46%]")}
                  {renderSortHeader("team", "w-[16%]")}
                  {renderSortHeader("role", "w-[13%]")}
                  {renderSortHeader("status", "w-[13%]")}
                  <th scope="col" className="w-[12%] text-right">
                    <span className="sr-only">동작</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => (
                  <tr
                    key={`${row.kind}-${row.id}`}
                    className={row.kind === "member" ? "cursor-pointer" : undefined}
                    onClick={() => {
                      if (row.kind === "member") {
                        void navigate({
                          to: "/admin/members/$userId",
                          params: { userId: row.publicId ?? row.id },
                        });
                      }
                    }}
                  >
                    <td>
                      <ProfileCard
                        profile={buildRowProfile(row)}
                        placement="bottom"
                        onMessage={
                          row.kind === "member" &&
                          row.status === "active" &&
                          meQuery.data?.id !== row.id
                            ? () => startDmMutation.mutate(row.id)
                            : undefined
                        }
                        messageLoading={startDmMutation.isPending}
                        onViewProfile={
                          row.kind === "member"
                            ? () =>
                                void navigate({
                                  to: "/admin/members/$userId",
                                  params: { userId: row.publicId ?? row.id },
                                })
                            : undefined
                        }
                        profileLabel="상세 보기"
                        triggerClassName="max-w-full gap-3 min-w-0 hover:opacity-85 transition-opacity"
                      >
                        <UserAvatar
                          seed={row.seed}
                          member={row.user?.avatarMember}
                          avatarStyle={row.user?.avatarStyle}
                          bgColor={row.user?.avatarBgColor}
                          avatarUrl={row.user?.avatarUrl}
                          dominantColor={row.user?.avatarDominantColor}
                          size={36}
                        />
                        <div className="flex flex-col min-w-0">
                          <span className="text-[14px] leading-5 font-medium text-normal truncate">
                            {row.displayName}
                          </span>
                          <span className="text-[12px] leading-4 text-quiet truncate">
                            {row.email}
                          </span>
                        </div>
                      </ProfileCard>
                    </td>
                    <td className="text-[12px] font-medium text-quiet whitespace-nowrap">
                      {row.teamName}
                    </td>
                    <td>{renderRoleBadge(row)}</td>
                    <td>
                      {row.status === "active" ? (
                        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-success-on-quiet whitespace-nowrap">
                          <span className="w-1.5 h-1.5 rounded-full bg-success" />
                          활성
                        </span>
                      ) : row.status === "invited" ? (
                        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-warning-on-quiet whitespace-nowrap">
                          <span className="w-1.5 h-1.5 rounded-full bg-warning" />
                          대기
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-quiet whitespace-nowrap">
                          <span className="w-1.5 h-1.5 rounded-full bg-current opacity-55" />
                          비활성
                        </span>
                      )}
                    </td>
                    <td
                      className="text-right relative !overflow-visible"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {row.kind === "invite" && row.invitation ? (
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            disabled={resendInviteMutation.isPending}
                            onClick={() => resendInviteMutation.mutate(row.invitation!)}
                            className="h-8 px-2 rounded-selector text-[12px] font-medium text-normal hover:bg-brand-quiet transition-colors whitespace-nowrap"
                          >
                            재전송
                          </button>
                          <button
                            type="button"
                            aria-label={`${row.email} 초대 취소`}
                            disabled={revokeInviteMutation.isPending}
                            onClick={() => revokeInviteMutation.mutate(row.invitation!.id)}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-selector text-quiet hover:text-danger hover:bg-danger-quiet transition-colors"
                          >
                            <Icon name="close" size={14} />
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            aria-label={`${row.displayName} 메뉴`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuId((prev) => (prev === row.id ? null : row.id));
                            }}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-selector text-quiet hover:text-normal hover:bg-surface-hover active:bg-surface-active transition-colors"
                          >
                            <Icon name="menu-dots-vertical" variant="solid" size={17} />
                          </button>
                          {openMenuId === row.id ? (
                            <div
                              role="menu"
                              className="cowork-menu-popover absolute right-3.5 top-12 z-30"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                role="menuitem"
                                className="cowork-menu-item"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  void navigate({
                                    to: "/admin/members/$userId",
                                    params: { userId: row.publicId ?? row.id },
                                  });
                                }}
                              >
                                <span>상세 보기</span>
                              </button>
                              {row.status === "active" ? (
                                <button
                                  type="button"
                                  role="menuitem"
                                  data-danger=""
                                  className="cowork-menu-item"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setRemoveTarget(row);
                                  }}
                                >
                                  <span>탈퇴시키기</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="cowork-menu-item"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    reactivateMutation.mutate(row.id);
                                  }}
                                >
                                  <span>다시 활성화</span>
                                </button>
                              )}
                            </div>
                          ) : null}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {visibleRows.length === 0 ? (
              <div className="pt-4">
                <CoworkEmptyState
                  kind="search"
                  layout="compact"
                  title={emptyTitle}
                  description={
                    <>
                      검색어나 상태 필터를 바꾸면
                      <br />
                      다른 멤버를 찾을 수 있어요.
                    </>
                  }
                  actions={
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="cowork-btn-secondary h-9 px-3.5 text-[13px]"
                    >
                      <Icon name="refresh" size={14} />
                      <span>검색 · 필터 초기화</span>
                    </button>
                  }
                />
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* 모바일 콘텐츠 래퍼 (오픈 풀폭 리스트) */}
      <div className="flex md:hidden flex-1 flex-col mt-[56px] pb-10">
        <div className="px-5 pt-2 pb-2.5 border-b border-surface/70 flex flex-col gap-2.5">
          {mobileShowSearch ? (
            <label className="relative w-full">
              <span className="inline-flex items-center justify-center w-4 h-4 text-quiet absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                <Icon name="search" size={16} />
              </span>
              <input
                ref={mobileSearchInputRef}
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="검색"
                aria-label="멤버 검색"
                className="cowork-input h-10 pl-9 pr-9 text-[13.5px]"
              />
              <button
                type="button"
                aria-label="검색어 지우기"
                onClick={() => {
                  setSearchText("");
                  setMobileSearchOpen(false);
                }}
                className="w-7 h-7 rounded-selector inline-flex items-center justify-center text-quiet hover:bg-surface-hover hover:text-normal active:bg-surface-active transition-colors cursor-pointer absolute right-1.5 top-1/2 -translate-y-1/2"
              >
                <Icon name="close" size={13} />
              </button>
            </label>
          ) : null}

          <div className="flex items-center justify-between gap-2">
            <div role="group" aria-label="상태 필터" className="flex items-center gap-1">
              {(
                [
                  { id: "all", label: "전체" },
                  { id: "active", label: "활성" },
                  { id: "invited", label: "대기" },
                ] as const
              ).map((opt) => {
                const active = statusFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(opt.id)}
                    className={
                      active
                        ? "h-9 px-3 rounded-full bg-surface-selected text-normal text-[13px] font-medium transition-colors cursor-pointer"
                        : "h-9 px-3 rounded-full text-quiet hover:bg-surface-hover hover:text-normal active:bg-surface-active text-[13px] font-medium transition-colors cursor-pointer"
                    }
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {visibleRows.length === 0 ? (
              <span className="text-[12px] font-medium text-quiet tabular-nums shrink-0">0명</span>
            ) : (
              <button
                type="button"
                onClick={handleMobileSortCycle}
                className="inline-flex items-center gap-1 h-9 px-3 rounded-selector bg-brand-quiet hover:opacity-85 active:opacity-75 text-normal text-[13px] font-medium transition-opacity cursor-pointer shrink-0"
              >
                <span>{sortKey ? SORT_LABELS[sortKey] : "기본"}</span>
                {sortKey && sortDir !== "none" ? (
                  <Icon name={sortDir === "asc" ? "chevron-up" : "chevron-down"} size={12} />
                ) : null}
              </button>
            )}
          </div>
        </div>

        {usersQuery.isLoading ? (
          <div className="py-12 flex justify-center">
            <Spinner label="멤버 목록 불러오는 중" />
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="px-3 pt-10">
            <CoworkEmptyState
              kind="search"
              layout="compact"
              title={emptyTitle}
              description={
                <>
                  검색어나 상태 필터를 바꾸면
                  <br />
                  다른 멤버를 찾을 수 있어요.
                </>
              }
              actions={
                <button
                  type="button"
                  onClick={resetFilters}
                  className="cowork-btn-secondary h-9 px-3.5 text-[12px]"
                >
                  <Icon name="refresh" size={14} />
                  <span>검색 · 필터 초기화</span>
                </button>
              }
            />
          </div>
        ) : (
          <ul aria-label="멤버 목록" className="flex-1 flex flex-col pt-1">
            {visibleRows.map((row, idx) => (
              <li key={`${row.kind}-${row.id}`}>
                <div
                  role={row.kind === "member" ? "button" : undefined}
                  tabIndex={row.kind === "member" ? 0 : undefined}
                  onClick={() => {
                    if (row.kind === "member") {
                      void navigate({
                        to: "/admin/members/$userId",
                        params: { userId: row.publicId ?? row.id },
                      });
                    }
                  }}
                  onKeyDown={(e) => {
                    if (row.kind === "member" && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      void navigate({
                        to: "/admin/members/$userId",
                        params: { userId: row.publicId ?? row.id },
                      });
                    }
                  }}
                  className={`px-5 py-3.5 flex items-center justify-between gap-3 transition-colors ${
                    row.kind === "member"
                      ? "hover:bg-surface-hover active:bg-surface-active cursor-pointer"
                      : ""
                  }`}
                >
                  <ProfileCard
                    profile={buildRowProfile(row)}
                    onMessage={
                      row.kind === "member" &&
                      row.status === "active" &&
                      meQuery.data?.id !== row.id
                        ? () => startDmMutation.mutate(row.id)
                        : undefined
                    }
                    messageLoading={startDmMutation.isPending}
                    onViewProfile={
                      row.kind === "member"
                        ? () =>
                            void navigate({
                              to: "/admin/members/$userId",
                              params: { userId: row.publicId ?? row.id },
                            })
                        : undefined
                    }
                    profileLabel="상세 보기"
                    triggerClassName="flex-1 min-w-0 gap-3"
                  >
                    <UserAvatar
                      seed={row.seed}
                      member={row.user?.avatarMember}
                      avatarStyle={row.user?.avatarStyle}
                      bgColor={row.user?.avatarBgColor}
                      avatarUrl={row.user?.avatarUrl}
                      dominantColor={row.user?.avatarDominantColor}
                      size={40}
                    />
                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[14px] leading-5 font-medium text-normal truncate">
                          {row.displayName}
                        </span>
                        {renderRoleBadge(row, true)}
                        {row.status === "invited" ? (
                          <span className="inline-flex items-center gap-1 text-[11px] leading-4 font-medium text-warning-on-quiet shrink-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-warning" />
                            대기
                          </span>
                        ) : null}
                      </div>
                      <span className="text-[12px] leading-4 text-quiet truncate">
                        {row.teamName} · {row.email}
                      </span>
                    </div>
                  </ProfileCard>

                  {row.kind === "invite" && row.invitation ? (
                    <button
                      type="button"
                      disabled={resendInviteMutation.isPending}
                      onClick={(e) => {
                        e.stopPropagation();
                        resendInviteMutation.mutate(row.invitation!);
                      }}
                      className="h-8 px-2 rounded-selector text-[12px] font-medium text-normal hover:bg-surface-hover active:bg-surface-active transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                    >
                      재전송
                    </button>
                  ) : (
                    <div className="flex items-center gap-1 shrink-0">
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          row.status === "active" ? "bg-success" : "bg-current opacity-55"
                        }`}
                        title={row.status === "active" ? "활성" : "비활성"}
                      />
                      <span className="w-8 h-8 rounded-selector flex items-center justify-center text-quiet">
                        <Icon name="chevron-right" size={16} />
                      </span>
                    </div>
                  )}
                </div>
                {idx < visibleRows.length - 1 ? (
                  <div className="ml-[72px] mr-5 h-px bg-surface-border/70" />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      <AdminMemberInviteModal
        open={inviteOpen}
        roles={roles}
        teams={teams}
        onClose={() => setInviteOpen(false)}
      />

      <DestructiveConfirmDialog
        open={Boolean(removeTarget)}
        title="멤버를 탈퇴시킬까요?"
        summary={
          removeTarget ? (
            <div className="rounded-field bg-surface-lowered px-3.5 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <UserAvatar
                  seed={removeTarget.seed}
                  member={removeTarget.user?.avatarMember}
                  avatarStyle={removeTarget.user?.avatarStyle}
                  bgColor={removeTarget.user?.avatarBgColor}
                  avatarUrl={removeTarget.user?.avatarUrl}
                  dominantColor={removeTarget.user?.avatarDominantColor}
                  size={36}
                />
                <div className="flex flex-col min-w-0">
                  <span className="text-[14px] font-medium text-normal truncate">
                    {removeTarget.displayName}
                  </span>
                  <span className="text-[12px] leading-4 text-quiet truncate">
                    {removeTarget.email}
                  </span>
                </div>
              </div>
              <span className="text-[11px] leading-4 px-2 py-0.5 rounded-selector bg-surface border border-surface text-quiet shrink-0">
                {removeTarget.teamName} · {removeTarget.roleLabel}
              </span>
            </div>
          ) : null
        }
        description="탈퇴하면 워크스페이스와 모든 팀 공간 접근이 즉시 해제돼요. 작성한 문서와 기록은 유지되며, 필요하면 언제든 다시 초대할 수 있어요."
        confirmWord="탈퇴"
        confirmLabel="탈퇴시키기"
        busy={removeMutation.isPending}
        onConfirm={() => {
          if (removeTarget) removeMutation.mutate(removeTarget.id);
        }}
        onClose={() => setRemoveTarget(null)}
      />
    </div>
  );
}
