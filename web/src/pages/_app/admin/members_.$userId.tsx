import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Callout, Spinner, useToast } from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import {
  loadMemberExtras,
  saveMemberExtras,
} from "@/features/admin/member-extras-adapter";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { MemberDetailView, RoleView, TeamView } from "@/shared/api/types";
import { DestructiveConfirmDialog } from "@/shared/ui/destructive-confirm-dialog";
import { DirtyActionBar } from "@/shared/ui/dirty-action-bar";
import { Icon } from "@/shared/ui/icon";

export const Route = createFileRoute("/_app/admin/members_/$userId")({
  component: AdminMemberDetailPage,
});

function formatDotDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}. ${m}. ${d}`;
}

/**
 * 4-E / 4-EM. 관리자 · 멤버 상세 (/admin/members/$userId).
 * 통합 뷰+편집 폼, L2 DirtyActionBar, 모바일 텔레그램식 중앙 아바타 헤더, 탈퇴 확인 모달.
 */
function AdminMemberDetailPage() {
  const { userId } = Route.useParams();

  const detailQuery = useQuery({
    queryKey: denQueryKeys.memberDetail(userId),
    queryFn: () => denApi.auth.getMemberDetail(userId),
  });
  const rolesQuery = useQuery({
    queryKey: denQueryKeys.roles,
    queryFn: () => denApi.roles.list(),
  });
  const teamsQuery = useQuery({
    queryKey: denQueryKeys.teams,
    queryFn: () => denApi.teams.list(),
  });

  if (detailQuery.isLoading) {
    return (
      <div className="coop-v2-page items-center justify-center py-20">
        <Spinner label="멤버 정보 불러오는 중" />
      </div>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <div className="coop-v2-page px-5 md:px-10 py-10 flex flex-col gap-4">
        <Link to="/admin/members" className="inline-flex items-center gap-1 text-[13px] text-quiet hover:text-normal self-start">
          <Icon name="arrow-left" size={14} />
          <span>멤버</span>
        </Link>
        <Callout color="danger" size="s">
          <p>멤버 상세 정보를 불러오지 못했어요.</p>
        </Callout>
      </div>
    );
  }

  return (
    <MemberDetailEditor
      key={`${detailQuery.data.id}-${detailQuery.data.displayName}-${detailQuery.data.primaryTeamId ?? ""}-${(detailQuery.data.roleIds ?? []).join(",")}`}
      member={detailQuery.data}
      roles={rolesQuery.data ?? []}
      teams={teamsQuery.data?.items ?? []}
    />
  );
}

function MemberDetailEditor({
  member,
  roles,
  teams,
}: {
  member: MemberDetailView;
  roles: RoleView[];
  teams: TeamView[];
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { crew } = useDenTheme();

  const initialExtras = useMemo(() => loadMemberExtras(member.id), [member.id]);
  const initialRoleId = member.roleIds?.[0] ?? roles.find((r) => r.slug === member.role)?.id ?? "";
  const initialTeamId = member.primaryTeamId ?? member.teams?.[0]?.id ?? "";

  const [roleId, setRoleId] = useState(initialRoleId);
  const [teamId, setTeamId] = useState(initialTeamId);
  const [displayName, setDisplayName] = useState(member.displayName);
  const [phone, setPhone] = useState(initialExtras.phone);
  const [birthDate, setBirthDate] = useState(initialExtras.birthDate);
  const [title, setTitle] = useState(member.title ?? "");
  const [note, setNote] = useState(initialExtras.note);
  const [menuOpen, setMenuOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onWindowClick = () => setMenuOpen(false);
    window.addEventListener("click", onWindowClick);
    return () => window.removeEventListener("click", onWindowClick);
  }, [menuOpen]);

  const avatarSrc = avatarPresetDataUri({ crew, seed: member.id });
  const joinDateLabel = formatDotDate(member.createdAt);
  const teamLabel = teams.find((t) => t.id === initialTeamId)?.name ?? "미지정";
  const roleLabel =
    roles.find((r) => r.id === initialRoleId)?.name ??
    (member.role === "owner" ? "소유자" : member.role === "admin" ? "관리자" : "멤버");

  const isDirty =
    roleId !== initialRoleId ||
    teamId !== initialTeamId ||
    displayName !== member.displayName ||
    phone !== initialExtras.phone ||
    birthDate !== initialExtras.birthDate ||
    title !== (member.title ?? "") ||
    note !== initialExtras.note;

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: denQueryKeys.memberDetail(member.id) });
    void queryClient.invalidateQueries({ queryKey: denQueryKeys.users });
    void queryClient.invalidateQueries({ queryKey: denQueryKeys.roles });
    void queryClient.invalidateQueries({ queryKey: denQueryKeys.teams });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (displayName !== member.displayName || title !== (member.title ?? "")) {
        await denApi.auth.updateMember(member.id, {
          displayName: displayName.trim() || member.displayName,
          title: title.trim(),
        });
      }
      if (roleId && roleId !== initialRoleId) {
        const nextRoleIds = [roleId, ...(member.roleIds ?? []).filter((id) => id !== initialRoleId && id !== roleId)];
        await denApi.auth.replaceUserRoles(member.id, nextRoleIds);
      }
      if (teamId !== initialTeamId) {
        const existingTeamIds = (member.teams ?? []).map((t) => t.id);
        const nextTeamIds = teamId
          ? Array.from(new Set([teamId, ...existingTeamIds.filter((id) => id !== initialTeamId)]))
          : existingTeamIds.filter((id) => id !== initialTeamId);
        await denApi.auth.replaceUserTeams(member.id, nextTeamIds, teamId || null);
      }
      saveMemberExtras(member.id, {
        phone: phone.trim(),
        birthDate,
        note: note.trim(),
      });
    },
    onSuccess: () => {
      invalidateAll();
      toast.show({ title: "멤버 정보를 저장했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "저장에 실패했어요.",
        color: "danger",
      });
    },
  });

  const removeMutation = useMutation({
    mutationFn: () => denApi.auth.updateUserStatus(member.id, false),
    onSuccess: () => {
      invalidateAll();
      setRemoveOpen(false);
      toast.show({ title: "멤버를 워크스페이스에서 탈퇴시켰어요.", color: "success" });
      void navigate({ to: "/admin/members" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "탈퇴 처리에 실패했어요.",
        color: "danger",
      });
    },
  });

  const reactivateMutation = useMutation({
    mutationFn: () => denApi.auth.updateUserStatus(member.id, true),
    onSuccess: () => {
      invalidateAll();
      toast.show({ title: "멤버를 다시 활성화했어요.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "활성화에 실패했어요.",
        color: "danger",
      });
    },
  });

  const handleReset = () => {
    setRoleId(initialRoleId);
    setTeamId(initialTeamId);
    setDisplayName(member.displayName);
    setPhone(initialExtras.phone);
    setBirthDate(initialExtras.birthDate);
    setTitle(member.title ?? "");
    setNote(initialExtras.note);
  };

  return (
    <div className="coop-v2-page">
      {/* 데스크톱 헤더 */}
      <header className="hidden md:flex px-10 pt-8 pb-5 border-b border-surface shrink-0 flex-col">
        <Link
          to="/admin/members"
          className="inline-flex items-center gap-1 self-start text-[12px] leading-4 font-medium text-quiet hover:text-normal transition-colors"
        >
          <Icon name="arrow-left" size={13} />
          <span>멤버</span>
        </Link>

        <div className="mt-2.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={avatarSrc}
              alt=""
              className="w-11 h-11 rounded-full object-cover bg-surface-lowered shrink-0"
            />
            <div className="flex flex-col min-w-0">
              <h1 className="text-[20px] leading-6 font-semibold tracking-[-0.025em] text-normal truncate">
                {displayName || "멤버"}
              </h1>
              <span className="text-[13px] leading-5 text-quiet truncate">{member.email}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 relative">
            {member.isActive ? (
              <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-selector bg-success-quiet text-[12px] font-medium text-success-on-quiet shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-success-on-quiet" />
                활성
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-selector bg-surface-lowered text-[12px] font-medium text-quiet shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-quiet" />
                비활성
              </span>
            )}
            <button
              type="button"
              aria-label="멤버 추가 메뉴"
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen((prev) => !prev);
              }}
              className="w-8 h-8 rounded-selector inline-flex items-center justify-center text-quiet hover:text-normal hover:bg-surface-lowered transition-colors"
            >
              <Icon name="menu-dots-vertical" size={16} />
            </button>
            {menuOpen ? (
              <div
                role="menu"
                className="coop-menu-popover absolute right-0 top-10 z-30"
                onClick={(e) => e.stopPropagation()}
              >
                {member.isActive ? (
                  <button
                    type="button"
                    role="menuitem"
                    data-danger=""
                    className="coop-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      setRemoveOpen(true);
                    }}
                  >
                    탈퇴시키기
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    className="coop-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      reactivateMutation.mutate();
                    }}
                  >
                    다시 활성화
                  </button>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </header>

      {/* 모바일 텔레그램식 헤더 (좌측 원형 ←만, 우측 ⋮ 미표시) */}
      <header className="coop-mobile-bar md:hidden" data-no-fade="">
        <div className="coop-mobile-bar-left">
          <Link
            to="/admin/members"
            aria-label="멤버 목록으로 돌아가기"
            className="coop-liquid-glass-btn shrink-0"
          >
            <Icon name="arrow-left" size={18} />
          </Link>
        </div>
      </header>

      {/* 모바일 중앙 프로필 요약 */}
      <section
        aria-label="멤버 프로필"
        className="flex md:hidden bg-surface px-5 pt-5 pb-5 border-b border-surface flex-col items-center text-center"
      >
        <img
          src={avatarSrc}
          alt=""
          className="w-[72px] h-[72px] rounded-full object-cover bg-surface-lowered shrink-0"
        />
        <h1 className="mt-3 text-[20px] leading-7 font-semibold tracking-[-0.025em] text-normal">
          {displayName || "멤버"}
        </h1>
        <span className="mt-0.5 text-[13px] leading-5 text-quiet">{member.email}</span>
        <div className="mt-2 flex items-center justify-center gap-2">
          {member.isActive ? (
            <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-selector bg-success-quiet text-[11.5px] font-medium text-success-on-quiet shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-success-on-quiet" />
              활성
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-selector bg-surface-lowered text-[11.5px] font-medium text-quiet shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-quiet" />
              비활성
            </span>
          )}
          <span className="font-mono text-[11.5px] leading-4 text-quiet tabular-nums">
            {joinDateLabel} 가입
          </span>
        </div>
      </section>

      {/* 통합 뷰+편집 본문 */}
      <div className="flex-1 px-5 md:px-10 pt-5 md:pt-6 pb-28 md:pb-24 flex flex-col gap-5 md:gap-6">
        {/* 1. 조직 정보 */}
        <section aria-label="조직 정보" className="flex flex-col gap-3 md:gap-4">
          <h2 className="text-[11.5px] md:text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
            조직 정보
          </h2>

          {/* 데스크톱 2열 설정 행 */}
          <div className="hidden md:flex flex-col gap-4">
            <div className="flex items-center justify-between gap-6">
              <div className="flex flex-col gap-0.5 min-w-0">
                <label htmlFor="f-member-role" className="text-[13px] font-medium text-normal">
                  권한
                </label>
                <span className="text-[12.5px] leading-4 text-quiet">
                  워크스페이스 관리 접근 수준
                </span>
              </div>
              <select
                id="f-member-role"
                value={roleId}
                onChange={(e) => setRoleId(e.target.value)}
                className="coop-select w-[240px] shrink-0"
              >
                {roles.length === 0 ? (
                  <option value={initialRoleId}>{roleLabel}</option>
                ) : (
                  roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="flex items-center justify-between gap-6">
              <div className="flex flex-col gap-0.5 min-w-0">
                <label htmlFor="f-member-team" className="text-[13px] font-medium text-normal">
                  소속 팀
                </label>
                <span className="text-[12.5px] leading-4 text-quiet">
                  함께 협업하는 기본 팀 공간
                </span>
              </div>
              <select
                id="f-member-team"
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
                className="coop-select w-[240px] shrink-0"
              >
                <option value="">미지정</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between gap-6 pt-1">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[13px] font-medium text-normal">가입일</span>
                <span className="text-[12.5px] leading-4 text-quiet">
                  워크스페이스 합류 일자
                </span>
              </div>
              <span className="font-mono text-[13px] leading-5 text-quiet tabular-nums">
                {joinDateLabel}
              </span>
            </div>
          </div>

          {/* 모바일 2열 셀렉트 */}
          <div className="grid md:hidden grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1.5 min-w-0">
              <span className="text-[12px] font-medium text-normal">권한</span>
              <select
                value={roleId}
                onChange={(e) => setRoleId(e.target.value)}
                className="coop-select text-[13px]"
              >
                {roles.length === 0 ? (
                  <option value={initialRoleId}>{roleLabel}</option>
                ) : (
                  roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))
                )}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 min-w-0">
              <span className="text-[12px] font-medium text-normal">소속 팀</span>
              <select
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
                className="coop-select text-[13px]"
              >
                <option value="">미지정</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>

        {/* 2. 기본 및 선택 정보 */}
        <section
          aria-label="기본 및 선택 정보"
          className="border-t border-surface pt-5 md:pt-6 flex flex-col gap-3.5 md:gap-4"
        >
          <h2 className="text-[11.5px] md:text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
            기본 및 선택 정보
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 md:gap-4">
            <label className="flex flex-col gap-1.5 min-w-0">
              <span className="text-[12px] md:text-[13px] font-medium text-normal">이름</span>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="coop-input"
              />
            </label>

            <div className="flex flex-col gap-1.5 min-w-0">
              <div className="flex items-center justify-between">
                <span className="text-[12px] md:text-[13px] font-medium text-normal">이메일</span>
                <span className="text-[11px] font-medium text-success-on-quiet">인증됨</span>
              </div>
              <input
                type="email"
                value={member.email}
                readOnly
                className="coop-input text-quiet cursor-default"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5 md:contents">
              <label className="flex flex-col gap-1.5 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[12px] md:text-[13px] font-medium text-normal">전화번호</span>
                  <span className="text-[10.5px] md:text-[11px] text-quiet">선택</span>
                </div>
                <input
                  type="tel"
                  placeholder="미입력"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="coop-input text-[13px] md:text-[14px] tabular-nums"
                />
              </label>

              <label className="flex flex-col gap-1.5 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[12px] md:text-[13px] font-medium text-normal">생년월일</span>
                  <span className="text-[10.5px] md:text-[11px] text-quiet">선택</span>
                </div>
                <input
                  type="date"
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                  className="coop-input px-2.5 md:px-3 text-[13px] md:text-[14px] tabular-nums"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1.5 min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[12px] md:text-[13px] font-medium text-normal">직함</span>
                <span className="text-[10.5px] md:text-[11px] text-quiet">선택</span>
              </div>
              <input
                type="text"
                placeholder="미입력"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="coop-input"
              />
            </label>

            <label className="flex flex-col gap-1.5 min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[12px] md:text-[13px] font-medium text-normal">메모</span>
                <span className="text-[10.5px] md:text-[11px] text-quiet">선택</span>
              </div>
              <input
                type="text"
                placeholder="미입력"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="coop-input"
              />
            </label>
          </div>
        </section>

        {/* 3. 위험 작업 */}
        <section aria-label="위험 작업" className="border-t border-surface pt-5 md:pt-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 md:gap-6">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="text-[13px] font-medium text-normal">
                {member.isActive ? "워크스페이스에서 탈퇴시키기" : "워크스페이스 다시 활성화"}
              </span>
              <span className="text-[12px] md:text-[12.5px] leading-4 text-quiet break-keep">
                {member.isActive
                  ? "접근 권한을 즉시 해제해요. 작성한 문서와 기록은 유지돼요."
                  : "비활성화된 계정의 접근 권한을 다시 열어요."}
              </span>
            </div>
            {member.isActive ? (
              <button
                type="button"
                onClick={() => setRemoveOpen(true)}
                className="w-full md:w-auto inline-flex items-center justify-center h-10 md:h-9 px-3.5 rounded-field bg-danger-quiet text-danger-on-quiet hover:opacity-90 text-[13px] font-medium transition-opacity shrink-0"
              >
                탈퇴시키기
              </button>
            ) : (
              <button
                type="button"
                disabled={reactivateMutation.isPending}
                onClick={() => reactivateMutation.mutate()}
                className="coop-btn-secondary w-full md:w-auto h-10 md:h-9 px-3.5 shrink-0"
              >
                {reactivateMutation.isPending ? "처리 중..." : "다시 활성화"}
              </button>
            )}
          </div>
        </section>
      </div>

      <DirtyActionBar
        dirty={isDirty}
        saving={saveMutation.isPending}
        onReset={handleReset}
        onSave={() => saveMutation.mutate()}
      />

      <DestructiveConfirmDialog
        open={removeOpen}
        title="멤버를 탈퇴시킬까요?"
        summary={
          <div className="rounded-field bg-surface-lowered px-3.5 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={avatarSrc}
                alt=""
                className="w-9 h-9 rounded-full object-cover bg-surface shrink-0"
              />
              <div className="flex flex-col min-w-0">
                <span className="text-[14px] font-medium text-normal truncate">
                  {member.displayName}
                </span>
                <span className="text-[12px] leading-4 text-quiet truncate">{member.email}</span>
              </div>
            </div>
            <span className="text-[11px] leading-4 px-2 py-0.5 rounded-selector bg-surface border border-surface text-quiet shrink-0">
              {teamLabel} · {roleLabel}
            </span>
          </div>
        }
        description="탈퇴하면 워크스페이스와 모든 팀 공간 접근이 즉시 해제돼요. 작성한 문서와 기록은 유지되며, 필요하면 언제든 다시 초대할 수 있어요."
        confirmWord="탈퇴"
        confirmLabel="탈퇴시키기"
        busy={removeMutation.isPending}
        onConfirm={() => removeMutation.mutate()}
        onClose={() => setRemoveOpen(false)}
      />
    </div>
  );
}
