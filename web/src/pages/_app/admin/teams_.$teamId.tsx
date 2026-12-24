import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BottomSheet, ModalDialog, Spinner, useToast } from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import { AdminTeamCreateModal } from "@/features/admin/admin-team-create-modal";
import { TeamAppearancePicker } from "@/features/admin/team-appearance-picker";
import {
  buildTeamTreeRows,
  loadTeamExtras,
  removeTeamExtras,
  resolveTeamColorStyle,
  saveTeamExtras,
} from "@/features/admin/team-extras-adapter";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type { TeamMemberView, TeamView, UserView } from "@/shared/api/types";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { DestructiveConfirmDialog } from "@/shared/ui/destructive-confirm-dialog";
import { DirtyActionBar } from "@/shared/ui/dirty-action-bar";
import { Icon, type IconName } from "@/shared/ui/icon";

export const Route = createFileRoute("/_app/admin/teams_/$teamId")({
  beforeLoad: ({ params }) => {
    if (params.teamId === "new") {
      throw redirect({ to: "/admin/teams" });
    }
  },
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.teams,
        queryFn: () => denApi.teams.list(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.users,
        queryFn: () => denApi.auth.listUsers(),
      }),
    ]),
  component: AdminTeamDetailPage,
});

interface TeamFormDraft {
  name: string;
  description: string;
  parentId: string;
  leadUserId: string;
  colorHex: string;
  icon: IconName | null;
}

function makeDraft(team: TeamView): TeamFormDraft {
  const extras = loadTeamExtras(team.id, team.slug);
  return {
    name: team.name,
    description: team.description,
    parentId: team.parentId ?? "",
    leadUserId: team.leadUserId ?? "",
    colorHex: extras.colorHex,
    icon: extras.icon,
  };
}

/**
 * 4-TD / 4-TDM / 4-TE / 4-TEM. 관리자 · 팀 상세 및 편집 (/admin/teams/$teamId).
 * - 데스크톱: ← 팀 + 클릭 가능한 컬러·아이콘 트리거(Linear·hilos 팝오버 피커) + 실시간 이름/@slug + ⋮ 메뉴.
 * - 모바일: 투명 플로팅 바 + 텔레그램식 중앙 대형 아이콘 배지 헤더.
 * - 문서(브라우저 끝) 스크롤 사용: 내부 overflow-y-auto 없음.
 */
function AdminTeamDetailPage() {
  const { teamId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const isMobile = useIsMobile();
  const { crew } = useDenTheme();

  const teamsQuery = useQuery({
    queryKey: denQueryKeys.teams,
    queryFn: () => denApi.teams.list(),
  });
  const usersQuery = useQuery({
    queryKey: denQueryKeys.users,
    queryFn: () => denApi.auth.listUsers(),
  });

  const teams = useMemo(() => teamsQuery.data?.items ?? [], [teamsQuery.data?.items]);
  const users = useMemo(() => usersQuery.data ?? [], [usersQuery.data]);
  const team = useMemo(() => teams.find((t) => t.id === teamId) ?? null, [teams, teamId]);

  const [draft, setDraft] = useState<TeamFormDraft | null>(null);
  const [baseline, setBaseline] = useState<TeamFormDraft | null>(null);
  const [syncedKey, setSyncedKey] = useState<string>("");

  const [pickerOpen, setPickerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [createSubOpen, setCreateSubOpen] = useState(false);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [memberSearch, setMemberSearch] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);
  const memberModalRef = useRef<HTMLDialogElement>(null);
  const memberSheetRef = useRef<HTMLDialogElement>(null);

  const currentSyncKey = team ? `${team.id}:${team.updatedAt}` : "";
  if (team && currentSyncKey !== syncedKey) {
    const fresh = makeDraft(team);
    setSyncedKey(currentSyncKey);
    setBaseline(fresh);
    setDraft(fresh);
  }

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [menuOpen]);

  useEffect(() => {
    const dialog = isMobile ? memberSheetRef.current : memberModalRef.current;
    if (!dialog) return;
    if (addMemberOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [addMemberOpen, isMobile]);

  const treeRows = useMemo(() => buildTeamTreeRows(teams), [teams]);
  const currentTreeRow = useMemo(
    () => treeRows.find((r) => r.team.id === teamId) ?? null,
    [treeRows, teamId],
  );
  const childTeams = useMemo(
    () =>
      teams
        .filter((t) => t.parentId === teamId)
        .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, "ko")),
    [teams, teamId],
  );

  const activeUsers = useMemo(
    () =>
      users
        .filter((u) => u.isActive)
        .sort((a, b) => a.displayName.localeCompare(b.displayName, "ko")),
    [users],
  );

  const availableMembers = useMemo(() => {
    if (!team) return [];
    const existingIds = new Set(team.members.map((m) => m.userId));
    const q = memberSearch.trim().toLowerCase();
    return activeUsers.filter((u) => {
      if (existingIds.has(u.id)) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.title ?? "").toLowerCase().includes(q)
      );
    });
  }, [team, activeUsers, memberSearch]);

  const isDirty = useMemo(() => {
    if (!draft || !baseline) return false;
    return (
      draft.name !== baseline.name ||
      draft.description !== baseline.description ||
      draft.parentId !== baseline.parentId ||
      draft.leadUserId !== baseline.leadUserId ||
      draft.colorHex.toUpperCase() !== baseline.colorHex.toUpperCase() ||
      draft.icon !== baseline.icon
    );
  }, [draft, baseline]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!team || !draft) throw new Error("팀 정보를 불러오지 못했어요.");
      const trimmedName = draft.name.trim();
      if (!trimmedName) {
        throw new Error("팀 이름을 입력해 주세요.");
      }
      saveTeamExtras(team.id, { colorHex: draft.colorHex, icon: draft.icon });
      return denApi.teams.update(team.id, {
        name: trimmedName,
        description: draft.description.trim(),
        parentId: draft.parentId || null,
        leadUserId: draft.leadUserId || null,
      });
    },
    onSuccess: (updated) => {
      const fresh = makeDraft(updated);
      setSyncedKey(`${updated.id}:${updated.updatedAt}`);
      setBaseline(fresh);
      setDraft(fresh);
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.teams });
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.users });
      toast.show({ title: "변경 사항을 저장했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError || err instanceof Error ? err.message : "저장에 실패했어요.",
        color: "danger",
      });
    },
  });

  const membersMutation = useMutation({
    mutationFn: (nextMembers: Array<{ userId: string; isPrimary: boolean }>) => {
      if (!team) throw new Error("팀 정보를 불러오지 못했어요.");
      return denApi.teams.replaceMembers(team.id, nextMembers);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.teams });
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.users });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "멤버 변경에 실패했어요.",
        color: "danger",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => denApi.teams.remove(teamId),
    onSuccess: () => {
      removeTeamExtras(teamId);
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.teams });
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.users });
      toast.show({ title: "팀을 삭제했어요.", color: "success" });
      setDeleteOpen(false);
      void navigate({ to: "/admin/teams" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "팀 삭제에 실패했어요.",
        color: "danger",
      });
    },
  });

  const handleToggleAffiliation = (member: TeamMemberView, isPrimary: boolean) => {
    if (!team || member.isPrimary === isPrimary) return;
    const next = team.members.map((m) => ({
      userId: m.userId,
      isPrimary: m.userId === member.userId ? isPrimary : m.isPrimary,
    }));
    membersMutation.mutate(next, {
      onSuccess: () => {
        toast.show({
          title: `${member.displayName}님을 '${isPrimary ? "주 소속" : "겸직"}'으로 변경했어요.`,
          color: "success",
        });
      },
    });
  };

  const handleRemoveMember = (member: TeamMemberView) => {
    if (!team) return;
    const next = team.members
      .filter((m) => m.userId !== member.userId)
      .map((m) => ({ userId: m.userId, isPrimary: m.isPrimary }));
    membersMutation.mutate(next, {
      onSuccess: () => {
        toast.show({ title: `${member.displayName}님을 팀에서 제외했어요.`, color: "success" });
      },
    });
  };

  const handleAddMember = (user: UserView) => {
    if (!team) return;
    const next = [
      ...team.members.map((m) => ({ userId: m.userId, isPrimary: m.isPrimary })),
      { userId: user.id, isPrimary: true },
    ];
    membersMutation.mutate(next, {
      onSuccess: () => {
        toast.show({ title: `${user.displayName}님을 추가했어요.`, color: "success" });
      },
    });
  };

  if (teamsQuery.isPending && !team) {
    return (
      <div className="coop-v2-page items-center justify-center py-24">
        <Spinner />
      </div>
    );
  }

  if (!team || !draft) {
    return (
      <div className="coop-v2-page px-5 md:px-10 pt-20 md:pt-12 pb-16 flex flex-col items-start gap-4">
        <h1 className="text-[20px] font-semibold text-normal">팀을 찾을 수 없어요</h1>
        <p className="text-[13.5px] text-quiet">삭제되었거나 주소가 잘못된 팀이에요.</p>
        <Link to="/admin/teams" className="coop-btn-secondary h-9 px-4">
          <Icon name="arrow-left" size={14} />
          <span>팀 목록으로</span>
        </Link>
      </div>
    );
  }

  const colorStyle = resolveTeamColorStyle(draft.colorHex);
  const displayName = draft.name.trim() || team.name;
  const descendantIds = currentTreeRow?.descendantIds ?? new Set<string>();
  const firstChildName = childTeams[0]?.name ?? "";
  const deleteDescription =
    childTeams.length > 0
      ? childTeams.length === 1
        ? `하위 팀 ${firstChildName}은 최상위로 이동해요. 멤버 계정과 문서는 그대로 유지돼요.`
        : `하위 팀 ${firstChildName} 외 ${childTeams.length - 1}개는 최상위로 이동해요. 멤버 계정과 문서는 그대로 유지돼요.`
      : "멤버 계정과 문서는 그대로 유지돼요. 되돌릴 수 없으니 신중하게 확인해 주세요.";

  const addMemberBody = (
    <div className="flex flex-col">
      <header className="px-5 md:px-6 pt-3.5 md:pt-6 pb-3 flex items-center justify-between gap-4">
        <h2 className="text-[18px] leading-6 font-semibold tracking-[-0.025em] text-normal">
          멤버 추가
        </h2>
        <button
          type="button"
          aria-label="닫기"
          onClick={() => {
            setAddMemberOpen(false);
            setMemberSearch("");
          }}
          className="w-8 h-8 rounded-selector bg-surface-lowered text-quiet hover:bg-neutral-quiet hover:text-normal inline-flex items-center justify-center shrink-0 transition-colors"
        >
          <Icon name="close" size={16} />
        </button>
      </header>
      <div className="px-5 md:px-6 pb-3">
        <label className="relative block">
          <Icon
            name="search"
            size={16}
            className="text-quiet absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          />
          <input
            type="text"
            value={memberSearch}
            onChange={(e) => setMemberSearch(e.target.value)}
            placeholder="이름 또는 이메일 검색"
            className="coop-input h-10 pl-9"
          />
        </label>
      </div>
      <div className="px-5 md:px-6 pb-6 max-h-[320px] overflow-y-auto flex flex-col divide-y divide-surface/70">
        {availableMembers.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-quiet">
            추가할 수 있는 멤버가 없어요.
          </p>
        ) : (
          availableMembers.map((user) => (
            <div key={user.id} className="py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={avatarPresetDataUri({ crew, seed: user.email || user.id })}
                  alt=""
                  className="w-9 h-9 rounded-full object-cover shrink-0 bg-surface-lowered"
                />
                <div className="flex flex-col min-w-0">
                  <span className="text-[14px] font-medium text-normal truncate">
                    {user.displayName}
                  </span>
                  <span className="text-[12px] text-quiet truncate">{user.email}</span>
                </div>
              </div>
              <button
                type="button"
                disabled={membersMutation.isPending}
                onClick={() => handleAddMember(user)}
                className="coop-btn-secondary h-8 px-3 shrink-0"
              >
                추가
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );

  return (
    <div className="coop-v2-page">
      {/* 모바일 투명 플로팅 바 */}
      <header className="coop-mobile-bar md:hidden" data-no-fade="">
        <div className="coop-mobile-bar-left">
          <Link
            to="/admin/teams"
            aria-label="팀 목록으로 돌아가기"
            className="coop-liquid-glass-btn"
          >
            <Icon name="arrow-left" size={18} />
          </Link>
        </div>
        <div className="coop-mobile-bar-right relative" ref={isMobile ? menuRef : undefined}>
          <button
            type="button"
            aria-label="팀 메뉴"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="coop-liquid-glass-btn"
          >
            <Icon name="menu-dots-vertical" size={17} />
          </button>
          {menuOpen && isMobile ? (
            <div className="coop-menu-popover absolute right-0 top-[44px] z-40">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setCreateSubOpen(true);
                }}
                className="coop-menu-item"
              >
                <Icon name="plus" size={15} />
                <span>하위 팀 추가</span>
              </button>
              <button
                type="button"
                data-danger=""
                onClick={() => {
                  setMenuOpen(false);
                  setDeleteOpen(true);
                }}
                className="coop-menu-item"
              >
                <Icon name="trash" size={15} />
                <span>팀 삭제</span>
              </button>
            </div>
          ) : null}
        </div>
      </header>

      {/* 데스크톱 헤더 */}
      <header className="hidden md:flex flex-col px-10 pt-8 pb-5 border-b border-surface shrink-0">
        <Link
          to="/admin/teams"
          className="inline-flex items-center gap-1 self-start text-[12px] leading-4 font-medium text-quiet hover:text-normal transition-colors"
        >
          <Icon name="arrow-left" size={13} />
          <span>팀</span>
        </Link>

        <div className="mt-2.5 flex items-center justify-between gap-4 relative">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              data-team-picker-trigger=""
              aria-label="팀 컬러 및 아이콘 변경"
              aria-expanded={pickerOpen}
              onClick={() => setPickerOpen((prev) => !prev)}
              className="w-10 h-10 rounded-[10px] inline-flex items-center justify-center shrink-0 transition-transform hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              style={{ backgroundColor: colorStyle.bg }}
            >
              {draft.icon ? (
                <Icon name={draft.icon} size={20} style={{ color: colorStyle.solid }} />
              ) : (
                <span
                  className="w-3 h-3 rounded-full"
                  style={{ backgroundColor: colorStyle.solid }}
                  aria-hidden="true"
                />
              )}
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-[20px] leading-6 font-semibold tracking-[-0.025em] text-normal truncate">
                {displayName}
              </h1>
              <span
                className="inline-flex items-center h-[22px] px-2 rounded-selector font-mono text-[11.5px] leading-4 font-medium shrink-0"
                style={{ backgroundColor: colorStyle.bg, color: colorStyle.fg }}
              >
                @{team.slug}
              </span>
            </div>
          </div>

          <div className="relative shrink-0" ref={!isMobile ? menuRef : undefined}>
            <button
              type="button"
              aria-label="팀 메뉴"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="w-8 h-8 rounded-selector inline-flex items-center justify-center text-quiet hover:text-normal hover:bg-surface-lowered transition-colors"
            >
              <Icon name="menu-dots-vertical" size={16} />
            </button>
            {menuOpen && !isMobile ? (
              <div className="coop-menu-popover absolute right-0 top-[38px] z-40">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setCreateSubOpen(true);
                  }}
                  className="coop-menu-item"
                >
                  <Icon name="plus" size={15} />
                  <span>하위 팀 추가</span>
                </button>
                <button
                  type="button"
                  data-danger=""
                  onClick={() => {
                    setMenuOpen(false);
                    setDeleteOpen(true);
                  }}
                  className="coop-menu-item"
                >
                  <Icon name="trash" size={15} />
                  <span>팀 삭제</span>
                </button>
              </div>
            ) : null}
          </div>

          {pickerOpen && !isMobile ? (
            <div className="absolute left-0 top-[50px] z-40">
              <TeamAppearancePicker
                open={pickerOpen}
                slug={team.slug}
                colorHex={draft.colorHex}
                icon={draft.icon}
                onChange={(next) =>
                  setDraft((prev) =>
                    prev ? { ...prev, colorHex: next.colorHex, icon: next.icon } : prev,
                  )
                }
                onClose={() => setPickerOpen(false)}
              />
            </div>
          ) : null}
        </div>
      </header>

      {/* 모바일 텔레그램식 중앙 대형 아이콘 배지 헤더 */}
      <section
        aria-label="팀 프로필"
        className="md:hidden relative px-5 pt-[28px] pb-5 border-b border-surface flex flex-col items-center text-center shrink-0"
      >
        <button
          type="button"
          data-team-picker-trigger=""
          aria-label="팀 컬러 및 아이콘 변경"
          aria-expanded={pickerOpen}
          onClick={() => setPickerOpen((prev) => !prev)}
          className="w-[64px] h-[64px] rounded-[18px] inline-flex items-center justify-center shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          style={{ backgroundColor: colorStyle.bg }}
        >
          {draft.icon ? (
            <Icon name={draft.icon} size={30} style={{ color: colorStyle.solid }} />
          ) : (
            <span
              className="w-5 h-5 rounded-full"
              style={{ backgroundColor: colorStyle.solid }}
              aria-hidden="true"
            />
          )}
        </button>
        <h1 className="mt-3 text-[20px] leading-7 font-semibold tracking-[-0.025em] text-normal">
          {displayName}
        </h1>
        <div className="mt-1.5">
          <span
            className="inline-flex items-center h-[22px] px-2 rounded-selector font-mono text-[12px] leading-4 font-medium"
            style={{ backgroundColor: colorStyle.bg, color: colorStyle.fg }}
          >
            @{team.slug}
          </span>
        </div>

        {pickerOpen && isMobile ? (
          <div className="absolute left-5 right-5 top-[156px] z-40 text-left">
            <TeamAppearancePicker
              open={pickerOpen}
              slug={team.slug}
              colorHex={draft.colorHex}
              icon={draft.icon}
              onChange={(next) =>
                setDraft((prev) =>
                  prev ? { ...prev, colorHex: next.colorHex, icon: next.icon } : prev,
                )
              }
              onClose={() => setPickerOpen(false)}
              className="w-full"
            />
          </div>
        ) : null}
      </section>

      {/* 본문: 브라우저 끝 스크롤 */}
      <div className="flex-1 px-5 md:px-10 pt-5 pb-28 flex flex-col gap-5">
        {/* 1. 기본 정보 */}
        <section aria-label="기본 정보" className="flex flex-col gap-3.5 md:gap-3">
          <h2 className="text-[11.5px] md:text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
            기본 정보
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 md:gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-[12.5px] md:text-[13px] font-medium text-normal">팀 이름</span>
              <input
                type="text"
                value={draft.name}
                onChange={(e) =>
                  setDraft((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                }
                className="coop-input h-10"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[12.5px] md:text-[13px] font-medium text-normal">슬러그</span>
              <div className="flex items-center h-10 px-3 rounded-field bg-surface-lowered border border-transparent">
                <span className="font-mono text-[13px] text-quiet select-none">@</span>
                <input
                  type="text"
                  value={team.slug}
                  readOnly
                  className="w-full bg-transparent border-0 p-0 font-mono text-[13px] text-quiet focus:ring-0 focus:outline-none cursor-default"
                />
              </div>
            </label>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-[12.5px] md:text-[13px] font-medium text-normal">설명</span>
            <textarea
              rows={2}
              value={draft.description}
              onChange={(e) =>
                setDraft((prev) => (prev ? { ...prev, description: e.target.value } : prev))
              }
              placeholder="팀이 맡은 역할이나 범위를 적어 주세요."
              className="coop-input h-auto py-2 resize-none"
            />
          </label>

          <div className="grid grid-cols-2 gap-2.5 md:gap-4">
            <label className="flex flex-col gap-1.5 min-w-0">
              <span className="text-[12.5px] md:text-[13px] font-medium text-normal">상위 팀</span>
              <select
                value={draft.parentId}
                onChange={(e) =>
                  setDraft((prev) => (prev ? { ...prev, parentId: e.target.value } : prev))
                }
                className="coop-select h-10"
              >
                <option value="">없음</option>
                {treeRows
                  .filter((r) => r.team.id !== team.id)
                  .map((row) => {
                    const isDescendant = descendantIds.has(row.team.id);
                    return (
                      <option key={row.team.id} value={row.team.id} disabled={isDescendant}>
                        {"\u00A0".repeat(row.depth * 2)}
                        {row.team.name}
                        {isDescendant ? " (하위)" : ""}
                      </option>
                    );
                  })}
              </select>
            </label>

            <label className="flex flex-col gap-1.5 min-w-0">
              <span className="text-[12.5px] md:text-[13px] font-medium text-normal">팀 리더</span>
              <select
                value={draft.leadUserId}
                onChange={(e) =>
                  setDraft((prev) => (prev ? { ...prev, leadUserId: e.target.value } : prev))
                }
                className="coop-select h-10"
              >
                <option value="">미지정</option>
                {activeUsers.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.displayName}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>

        {/* 2. 소속 멤버 */}
        <section aria-label="소속 멤버" className="border-t border-surface pt-5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-baseline gap-2">
              <h2 className="text-[11.5px] md:text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
                소속 멤버
              </h2>
              <span className="text-[12px] text-quiet tabular-nums">{team.members.length}명</span>
            </div>
            <button
              type="button"
              onClick={() => setAddMemberOpen(true)}
              className="coop-btn-secondary h-8 px-2.5 md:px-3 shrink-0"
            >
              <Icon name="plus" size={13} />
              <span className="md:hidden">추가</span>
              <span className="hidden md:inline">멤버 추가</span>
            </button>
          </div>

          {team.members.length === 0 ? (
            <p className="py-5 text-[13px] text-quiet">아직 배정된 멤버가 없어요.</p>
          ) : (
            <div className="flex flex-col divide-y divide-surface/70">
              {team.members.map((member) => {
                const isLead = draft.leadUserId === member.userId;
                return (
                  <div
                    key={member.userId}
                    className="py-2.5 flex items-center justify-between gap-2.5 md:gap-3"
                  >
                    <div className="flex items-center gap-2.5 md:gap-3 min-w-0">
                      <img
                        src={avatarPresetDataUri({ crew, seed: member.email || member.userId })}
                        alt=""
                        className="w-9 h-9 rounded-full object-cover shrink-0 bg-surface-lowered"
                      />
                      <div className="flex flex-col min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[13.5px] md:text-[14px] font-medium text-normal truncate">
                            {member.displayName}
                          </span>
                          {isLead ? (
                            <span className="inline-flex text-[11px] leading-4 px-1.5 py-0.5 rounded-selector bg-surface-lowered text-normal shrink-0">
                              리더
                            </span>
                          ) : null}
                        </div>
                        <span className="text-[11.5px] md:text-[12px] leading-4 text-quiet truncate">
                          {member.email}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 md:gap-2 shrink-0">
                      {/* 데스크톱: 주 소속 | 겸직 세그먼트 토글 */}
                      <div
                        role="group"
                        aria-label={`${member.displayName} 소속 구분`}
                        className="hidden md:inline-flex items-center p-0.5 rounded-selector bg-surface-lowered"
                      >
                        <button
                          type="button"
                          disabled={membersMutation.isPending}
                          onClick={() => handleToggleAffiliation(member, true)}
                          className={
                            member.isPrimary
                              ? "h-7 px-2.5 rounded-[5px] bg-surface border border-surface/70 text-normal text-[11.5px] font-medium"
                              : "h-7 px-2.5 rounded-[5px] border border-transparent text-quiet hover:text-normal text-[11.5px]"
                          }
                        >
                          주 소속
                        </button>
                        <button
                          type="button"
                          disabled={membersMutation.isPending}
                          onClick={() => handleToggleAffiliation(member, false)}
                          className={
                            !member.isPrimary
                              ? "h-7 px-2.5 rounded-[5px] bg-surface border border-surface/70 text-normal text-[11.5px] font-medium"
                              : "h-7 px-2.5 rounded-[5px] border border-transparent text-quiet hover:text-normal text-[11.5px]"
                          }
                        >
                          겸직
                        </button>
                      </div>

                      {/* 모바일: 단일 칩 클릭으로 주 소속/겸직 전환 */}
                      <button
                        type="button"
                        disabled={membersMutation.isPending}
                        onClick={() => handleToggleAffiliation(member, !member.isPrimary)}
                        className="md:hidden text-[11px] px-2 py-1 rounded-selector bg-surface-lowered text-normal shrink-0"
                      >
                        {member.isPrimary ? "주 소속" : "겸직"}
                      </button>

                      <button
                        type="button"
                        aria-label={`${member.displayName} 제외`}
                        disabled={membersMutation.isPending}
                        onClick={() => handleRemoveMember(member)}
                        className="w-8 h-8 rounded-selector inline-flex items-center justify-center text-quiet hover:text-danger-on-quiet hover:bg-danger-quiet transition-colors"
                      >
                        <Icon name="close" size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 3. 하위 팀 */}
        <section aria-label="하위 팀" className="border-t border-surface pt-5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-baseline gap-2">
              <h2 className="text-[11.5px] md:text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
                하위 팀
              </h2>
              <span className="text-[12px] text-quiet tabular-nums">{childTeams.length}개</span>
            </div>
            <button
              type="button"
              onClick={() => setCreateSubOpen(true)}
              className="coop-btn-secondary h-8 px-2.5 md:px-3 shrink-0"
            >
              <Icon name="plus" size={13} />
              <span>하위 팀 추가</span>
            </button>
          </div>

          {childTeams.length === 0 ? (
            <p className="py-3 text-[13px] text-quiet">연결된 하위 팀이 없어요.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {childTeams.map((child) => {
                const childExtras = loadTeamExtras(child.id, child.slug);
                const childStyle = resolveTeamColorStyle(childExtras.colorHex);
                return (
                  <Link
                    key={child.id}
                    to="/admin/teams/$teamId"
                    params={{ teamId: child.id }}
                    className="rounded-box bg-surface-raised border border-surface/80 hover:border-surface-strong px-3.5 md:px-4 py-3 flex items-center justify-between gap-3 md:gap-4 transition-colors"
                  >
                    <div className="flex items-center gap-2 md:gap-2.5 min-w-0">
                      {childExtras.icon ? (
                        <Icon
                          name={childExtras.icon}
                          size={17}
                          style={{ color: childStyle.solid }}
                        />
                      ) : (
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: childStyle.solid }}
                          aria-hidden="true"
                        />
                      )}
                      <span className="text-[14px] font-medium text-normal truncate">
                        {child.name}
                      </span>
                      <span
                        className="inline-flex items-center h-[20px] md:h-[22px] px-2 rounded-selector font-mono text-[11px] md:text-[11.5px] font-medium shrink-0"
                        style={{ backgroundColor: childStyle.bg, color: childStyle.fg }}
                      >
                        @{child.slug}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[12px] text-quiet tabular-nums">
                        {child.memberCount}명
                      </span>
                      <Icon name="chevron-right" size={16} className="text-quiet" />
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        {/* 4. 위험 작업 */}
        <section aria-label="팀 삭제" className="border-t border-surface pt-5">
          <div className="hidden md:flex items-center justify-between gap-6">
            <span className="text-[13px] font-medium text-normal">팀 삭제</span>
            <button
              type="button"
              onClick={() => setDeleteOpen(true)}
              className="inline-flex items-center justify-center h-9 px-3.5 rounded-field bg-danger-quiet text-danger-on-quiet hover:opacity-90 text-[13px] font-medium transition-opacity shrink-0"
            >
              팀 삭제
            </button>
          </div>
          <button
            type="button"
            onClick={() => setDeleteOpen(true)}
            className="md:hidden w-full h-10 rounded-field bg-danger-quiet text-danger-on-quiet text-[13px] font-medium"
          >
            팀 삭제
          </button>
        </section>
      </div>

      {/* L2 Liquid Glass 저장 바 */}
      <DirtyActionBar
        dirty={isDirty}
        saving={saveMutation.isPending}
        message={isMobile ? "저장하지 않은 변경 사항" : "저장하지 않은 변경 사항이 있어요."}
        onReset={() => {
          if (baseline) setDraft({ ...baseline });
          setPickerOpen(false);
        }}
        onSave={() => saveMutation.mutate()}
      />

      {/* 멤버 추가 모달 / 모바일 바텀 시트 */}
      {isMobile ? (
        <BottomSheet
          id="coop-team-add-member-sheet"
          ref={memberSheetRef}
          label="멤버 추가"
          onClose={() => {
            setAddMemberOpen(false);
            setMemberSearch("");
          }}
        >
          {addMemberBody}
        </BottomSheet>
      ) : (
        <ModalDialog
          id="coop-team-add-member-modal"
          ref={memberModalRef}
          label="멤버 추가"
          size="s"
          onClose={() => {
            setAddMemberOpen(false);
            setMemberSearch("");
          }}
        >
          {addMemberBody}
        </ModalDialog>
      )}

      {/* 하위 팀 추가 모달 */}
      <AdminTeamCreateModal
        open={createSubOpen}
        teams={teams}
        users={users}
        defaultParentId={team.id}
        onClose={() => setCreateSubOpen(false)}
      />

      {/* 팀 삭제 확인 (범용 확인어 "삭제") */}
      <DestructiveConfirmDialog
        open={deleteOpen}
        title="팀을 삭제할까요?"
        summary={
          <div className="rounded-field bg-surface-lowered px-3.5 py-3 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              {draft.icon ? (
                <Icon name={draft.icon} size={16} style={{ color: colorStyle.solid }} />
              ) : (
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: colorStyle.solid }}
                  aria-hidden="true"
                />
              )}
              <span className="text-[14px] font-semibold text-normal truncate">{team.name}</span>
              <span
                className="inline-flex items-center h-[20px] px-2 rounded-selector font-mono text-[11px] font-medium shrink-0"
                style={{ backgroundColor: colorStyle.bg, color: colorStyle.fg }}
              >
                @{team.slug}
              </span>
            </div>
            <span className="text-[11px] text-quiet tabular-nums shrink-0">
              하위 {childTeams.length} · {team.memberCount}명
            </span>
          </div>
        }
        description={deleteDescription}
        confirmWord="삭제"
        confirmLabel="팀 삭제"
        busy={deleteMutation.isPending}
        onConfirm={() => deleteMutation.mutate()}
        onClose={() => setDeleteOpen(false)}
      />
    </div>
  );
}
