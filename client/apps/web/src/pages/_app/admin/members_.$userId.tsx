import { useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Callout,
  Combobox,
  DatePicker,
  Select,
  Spinner,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import {
  buildTeamComboboxOptions,
  normalizeComboboxOptionalValue,
} from "@/features/admin";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { MemberDetailView, RoleView, TeamView, UserView } from "@/shared/api/types";
import { DestructiveConfirmDialog } from "@/shared/ui/destructive-confirm-dialog";
import { DirtyActionBar } from "@/shared/ui/dirty-action-bar";
import { Icon } from "@/shared/ui/icon";
import { UserAvatar } from "@/shared/ui/user-avatar";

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

  const { data: me } = useQuery(meQueryOptions());
  const detailQuery = useQuery({
    queryKey: coworkQueryKeys.memberDetail(userId),
    queryFn: () => coworkApi.auth.getMemberDetail(userId),
  });
  const rolesQuery = useQuery({
    queryKey: coworkQueryKeys.roles,
    queryFn: () => coworkApi.roles.list(),
  });
  const teamsQuery = useQuery({
    queryKey: coworkQueryKeys.teams,
    queryFn: () => coworkApi.teams.list(),
  });
  const usersQuery = useQuery({
    queryKey: coworkQueryKeys.users,
    queryFn: () => coworkApi.auth.listUsers(),
  });

  if (detailQuery.isLoading) {
    return (
      <div className="cowork-v2-page items-center justify-center py-20">
        <Spinner label="멤버 정보 불러오는 중" />
      </div>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <div className="cowork-v2-page px-5 md:px-10 py-10 flex flex-col gap-4">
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
      routeUserId={userId}
      member={detailQuery.data}
      roles={rolesQuery.data ?? []}
      teams={teamsQuery.data?.items ?? []}
      users={usersQuery.data ?? []}
      isMeOwner={me?.role === "owner"}
    />
  );
}

function MemberDetailEditor({
  routeUserId,
  member,
  roles,
  teams,
  users,
  isMeOwner,
}: {
  routeUserId: string;
  member: MemberDetailView;
  roles: RoleView[];
  teams: TeamView[];
  users: UserView[];
  isMeOwner: boolean;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const initialExtras = useMemo(
    () => ({
      phone: member.phone ?? "",
      birthDate: member.birthDate ?? "",
      note: member.note ?? "",
    }),
    [member.phone, member.birthDate, member.note],
  );
  const initialRoleId = member.roleIds?.[0] ?? roles.find((r) => r.slug === member.role)?.id ?? "";
  const initialTeamId = member.primaryTeamId ?? member.teams?.[0]?.id ?? "";

  const [roleId, setRoleId] = useState(initialRoleId);
  const [teamId, setTeamId] = useState(initialTeamId);
  const [displayName, setDisplayName] = useState(member.displayName);
  const [phone, setPhone] = useState(initialExtras.phone);
  const [birthDate, setBirthDate] = useState(initialExtras.birthDate);
  const [title, setTitle] = useState(member.title ?? "");
  const [note, setNote] = useState(initialExtras.note);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [resetSeq, setResetSeq] = useState(0);

  const joinDateLabel = formatDotDate(member.createdAt);
  const teamLabel = teams.find((t) => t.id === initialTeamId)?.name ?? "미지정";
  const roleLabel =
    roles.find((r) => r.id === initialRoleId)?.name ??
    (member.role === "owner" ? "소유자" : member.role === "admin" ? "관리자" : "멤버");

  const ownerRole = roles.find((r) => r.isSystem && r.slug === "owner");
  const ownerMemberIdSet = new Set(ownerRole?.memberIds ?? []);
  const activeOwnerIds = new Set(
    users.filter((u) => u.isActive && ownerMemberIdSet.has(u.id)).map((u) => u.id),
  );
  const isTargetOwner = member.role === "owner" || ownerMemberIdSet.has(member.id);
  const isSoleActiveOwner = isTargetOwner && member.isActive && activeOwnerIds.size <= 1;
  const roleSelectDisabled = isSoleActiveOwner || (!isMeOwner && isTargetOwner);
  const selectableRoles = isTargetOwner
    ? roles
    : roles.filter((r) => !(r.isSystem && r.slug === "owner"));

  const isDirty =
    roleId !== initialRoleId ||
    teamId !== initialTeamId ||
    displayName !== member.displayName ||
    phone !== initialExtras.phone ||
    birthDate !== initialExtras.birthDate ||
    title !== (member.title ?? "") ||
    note !== initialExtras.note;

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.memberDetail(routeUserId) });
    if (routeUserId !== member.id) {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.memberDetail(member.id) });
    }
    void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.users });
    void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.roles });
    void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.teams });
    void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.me });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (
        displayName !== member.displayName ||
        title !== (member.title ?? "") ||
        phone !== initialExtras.phone ||
        birthDate !== initialExtras.birthDate ||
        note !== initialExtras.note
      ) {
        await coworkApi.auth.updateMember(member.id, {
          displayName: displayName.trim() || member.displayName,
          title: title.trim(),
          phone: phone.trim(),
          birthDate,
          note: note.trim(),
        });
      }
      if (roleId && roleId !== initialRoleId) {
        await coworkApi.auth.replaceUserRoles(member.id, [roleId]);
      }
      if (teamId !== initialTeamId) {
        const existingTeamIds = (member.teams ?? []).map((t) => t.id);
        const nextTeamIds = teamId
          ? Array.from(new Set([teamId, ...existingTeamIds.filter((id) => id !== initialTeamId)]))
          : existingTeamIds.filter((id) => id !== initialTeamId);
        await coworkApi.auth.replaceUserTeams(member.id, nextTeamIds, teamId || null);
      }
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
    mutationFn: () => coworkApi.auth.updateUserStatus(member.id, false),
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
    mutationFn: () => coworkApi.auth.updateUserStatus(member.id, true),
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
    setResetSeq((n) => n + 1);
  };

  const teamOptions = buildTeamComboboxOptions({
    teams,
    currentValue: teamId,
    noneLabel: "미지정",
  });
  const teamComboboxKey = `member-team-${teams.length > 0 ? "ready" : "loading"}-${resetSeq}`;

  return (
    <div className="cowork-v2-page">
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
            <UserAvatar
              seed={member.id}
              member={member.avatarMember}
              avatarStyle={member.avatarStyle}
              bgColor={member.avatarBgColor}
              avatarUrl={member.avatarUrl}
              dominantColor={member.avatarDominantColor}
              size={44}
            />
            <div className="flex flex-col min-w-0">
              <h1 className="text-[20px] leading-6 font-semibold tracking-[-0.025em] text-normal truncate">
                {displayName || "멤버"}
              </h1>
              <span className="text-[13px] leading-5 text-quiet truncate">{member.email}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {member.isActive ? (
              <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-selector bg-success-quiet text-[12px] font-medium text-success-on-quiet shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-success" />
                활성
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-selector bg-surface-lowered text-[12px] font-medium text-quiet shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-current opacity-55" />
                비활성
              </span>
            )}
          </div>
        </div>
      </header>

      {/* 모바일 텔레그램식 헤더 (좌측 원형 ←만, 우측 ⋮ 미표시) */}
      <header className="cowork-mobile-bar md:hidden" data-no-fade="">
        <div className="cowork-mobile-bar-left">
          <Link
            to="/admin/members"
            aria-label="멤버 목록으로 돌아가기"
            className="cowork-liquid-glass-btn shrink-0"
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
        <UserAvatar
          seed={member.id}
          member={member.avatarMember}
          avatarStyle={member.avatarStyle}
          bgColor={member.avatarBgColor}
          avatarUrl={member.avatarUrl}
          dominantColor={member.avatarDominantColor}
          size={72}
        />
        <h1 className="mt-3 text-[20px] leading-7 font-semibold tracking-[-0.025em] text-normal">
          {displayName || "멤버"}
        </h1>
        <span className="mt-0.5 text-[13px] leading-5 text-quiet">{member.email}</span>
        <div className="mt-2 flex items-center justify-center gap-2">
          {member.isActive ? (
            <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-selector bg-success-quiet text-[11.5px] font-medium text-success-on-quiet shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-success" />
              활성
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-selector bg-surface-lowered text-[11.5px] font-medium text-quiet shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-current opacity-55" />
              비활성
            </span>
          )}
          <span className="text-[11.5px] leading-4 text-quiet tabular-nums">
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
                  역할
                </label>
                <span className="text-[12.5px] leading-4 text-quiet">
                  {isSoleActiveOwner ? (
                    <>
                      유일한 소유자는 역할을 직접 바꿀 수 없어요.
                      {isMeOwner && ownerRole ? (
                        <Link
                          to="/admin/roles/$roleId"
                          params={{ roleId: ownerRole.publicId ?? ownerRole.id }}
                          search={{ tab: "members" }}
                          className="text-normal font-medium underline underline-offset-2 ml-1"
                        >
                          소유자 이전 →
                        </Link>
                      ) : null}
                    </>
                  ) : !isTargetOwner && isMeOwner && ownerRole ? (
                    "소유자 권한은 역할 > 소유자에서 이전할 수 있어요."
                  ) : (
                    "워크스페이스 관리 접근 수준"
                  )}
                </span>
              </div>
              <Select
                id="f-member-role"
                value={roleId}
                disabled={roleSelectDisabled}
                onChange={(e) => setRoleId(e.target.value)}
                className="w-[240px] shrink-0"
              >
                {selectableRoles.length === 0 ? (
                  <option value={initialRoleId}>{roleLabel}</option>
                ) : (
                  selectableRoles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))
                )}
              </Select>
            </div>

            <div className="flex items-center justify-between gap-6">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[13px] font-medium text-normal">소속 팀</span>
                <span className="text-[12.5px] leading-4 text-quiet">
                  함께 협업하는 기본 팀 공간
                </span>
              </div>
              <div className="w-[240px] shrink-0">
                <Combobox
                  key={`${teamComboboxKey}-desktop`}
                  label="소속 팀"
                  placeholder="미지정 · 팀 검색"
                  value={teamId || null}
                  options={teamOptions}
                  onValueChange={(next) => setTeamId(normalizeComboboxOptionalValue(next))}
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-6 pt-1">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[13px] font-medium text-normal">가입일</span>
                <span className="text-[12.5px] leading-4 text-quiet">
                  워크스페이스 합류 일자
                </span>
              </div>
              <span className="text-[13px] leading-5 text-quiet tabular-nums">
                {joinDateLabel}
              </span>
            </div>
          </div>

          {/* 모바일 2열 셀렉트 */}
          <div className="grid md:hidden grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1.5 min-w-0">
              <span className="text-[12px] font-medium text-normal">역할</span>
              <Select
                value={roleId}
                disabled={roleSelectDisabled}
                onChange={(e) => setRoleId(e.target.value)}
                className="text-base md:text-[length:max(var(--hkui-sys-font-size-input-min,0px),13px)]"
              >
                {selectableRoles.length === 0 ? (
                  <option value={initialRoleId}>{roleLabel}</option>
                ) : (
                  selectableRoles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))
                )}
              </Select>
              {isSoleActiveOwner ? (
                <span className="text-[11px] leading-4 text-quiet">
                  유일한 소유자는 직접 변경할 수 없어요.
                  {isMeOwner && ownerRole ? (
                    <Link
                      to="/admin/roles/$roleId"
                      params={{ roleId: ownerRole.publicId ?? ownerRole.id }}
                      search={{ tab: "members" }}
                      className="text-normal font-medium underline underline-offset-2 ml-1"
                    >
                      소유자 이전 →
                    </Link>
                  ) : null}
                </span>
              ) : null}
            </label>
            <div className="flex flex-col gap-1.5 min-w-0">
              <span className="text-[12px] font-medium text-normal">소속 팀</span>
              <Combobox
                key={`${teamComboboxKey}-mobile`}
                label="소속 팀"
                placeholder="미지정 · 팀 검색"
                value={teamId || null}
                options={teamOptions}
                onValueChange={(next) => setTeamId(normalizeComboboxOptionalValue(next))}
              />
            </div>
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
              <TextField
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </label>

            <div className="flex flex-col gap-1.5 min-w-0">
              <div className="flex items-center justify-between">
                <span className="text-[12px] md:text-[13px] font-medium text-normal">이메일</span>
                <span className="text-[11px] font-medium text-success-on-quiet">인증됨</span>
              </div>
              <TextField
                type="email"
                aria-label="이메일"
                value={member.email}
                readOnly
                className="text-quiet cursor-default"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5 md:contents">
              <label className="flex flex-col gap-1.5 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[12px] md:text-[13px] font-medium text-normal">전화번호</span>
                  <span className="text-[10.5px] md:text-[11px] text-quiet">선택</span>
                </div>
                <TextField
                  type="tel"
                  placeholder="미입력"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="tabular-nums"
                />
              </label>

              <div className="flex flex-col gap-1.5 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[12px] md:text-[13px] font-medium text-normal">생년월일</span>
                    <span className="text-[10.5px] md:text-[11px] text-quiet">선택</span>
                  </div>
                  {birthDate ? (
                    <button
                      type="button"
                      onClick={() => setBirthDate("")}
                      className="text-[11px] font-medium text-quiet hover:text-normal transition-colors"
                    >
                      지우기
                    </button>
                  ) : null}
                </div>
                <DatePicker
                  value={birthDate || null}
                  onValueChange={(next) => setBirthDate(next)}
                  placeholder="미입력"
                  label="생년월일"
                  max={new Date().toISOString().slice(0, 10)}
                />
              </div>
            </div>

            <label className="flex flex-col gap-1.5 min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[12px] md:text-[13px] font-medium text-normal">직함</span>
                <span className="text-[10.5px] md:text-[11px] text-quiet">선택</span>
              </div>
              <TextField
                type="text"
                placeholder="미입력"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>

            <label className="flex flex-col gap-1.5 min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[12px] md:text-[13px] font-medium text-normal">메모</span>
                <span className="text-[10.5px] md:text-[11px] text-quiet">선택</span>
              </div>
              <TextField
                type="text"
                placeholder="미입력"
                value={note}
                onChange={(e) => setNote(e.target.value)}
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
                  ? isSoleActiveOwner
                    ? "유일한 소유자는 먼저 다른 멤버에게 소유자를 이전한 뒤 탈퇴시킬 수 있어요."
                    : "접근 권한을 즉시 해제해요. 작성한 문서와 기록은 유지돼요."
                  : "비활성화된 계정의 접근 권한을 다시 열어요."}
              </span>
            </div>
            {member.isActive ? (
              <button
                type="button"
                disabled={isSoleActiveOwner}
                onClick={() => setRemoveOpen(true)}
                className="w-full md:w-auto inline-flex items-center justify-center h-10 md:h-9 px-3.5 rounded-field bg-danger-quiet text-danger-on-quiet hover:opacity-90 text-[13px] font-medium transition-opacity shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
              >
                탈퇴시키기
              </button>
            ) : (
              <button
                type="button"
                disabled={reactivateMutation.isPending}
                onClick={() => reactivateMutation.mutate()}
                className="cowork-btn-secondary w-full md:w-auto h-10 md:h-9 px-3.5 shrink-0"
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
              <UserAvatar
                seed={member.id}
                member={member.avatarMember}
                avatarStyle={member.avatarStyle}
                bgColor={member.avatarBgColor}
                avatarUrl={member.avatarUrl}
                dominantColor={member.avatarDominantColor}
                size={36}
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
