import { useMemo, useRef, useState, type FormEvent } from "react";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Avatar,
  Badge,
  Button,
  Callout,
  Checkbox,
  Field,
  FieldGroup,
  ModalDialog,
  Spinner,
  TextField,
  Tabs,
  TabsList,
  TabsTab,
  useToast,
} from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useCoworkTheme } from "@/app/providers/theme-store";
import { AdminMemberDetail } from "@/features/admin/admin-member-detail";
import { AdminRolesPanel, type AdminRolesPanelHandle } from "@/features/admin/admin-roles-panel";
import { AdminTeamsPanel, type AdminTeamsPanelHandle } from "@/features/admin/admin-teams-panel";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { ProblemDetailsError } from "@/shared/api/http";
import type { CreatedInvitationView, UserInvitationView, UserView } from "@/shared/api/types";
import { formatRelativeDate } from "@/shared/lib/format-date";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import { StatusDotBadge } from "@/shared/ui/status-badge";
import { TableControlBar, TableFilterChip } from "@/shared/ui/table-controls";

type AdminUsersTab = "users" | "roles" | "teams";
type MemberFilter = "all" | "active" | "inactive" | "invited";

const MEMBER_FILTER_OPTIONS = [
  { value: "all", label: "전체" },
  { value: "active", label: "활성" },
  { value: "inactive", label: "비활성" },
  { value: "invited", label: "초대 대기" },
] as const;

export const Route = createFileRoute("/_app/admin/users")({
  validateSearch: (search: Record<string, unknown>): { tab?: AdminUsersTab } => {
    if (search.tab === "roles" || search.tab === "teams" || search.tab === "users") {
      return { tab: search.tab };
    }
    if (search.tab === "groups") return { tab: "roles" };
    return {};
  },
  beforeLoad: ({ search }) => {
    if (search.tab === "teams") {
      throw redirect({ to: "/admin/teams" });
    }
    if (search.tab === "roles") {
      throw redirect({ to: "/admin/roles" });
    }
    if (!search.tab || search.tab === "users") {
      throw redirect({ to: "/admin/members" });
    }
  },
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
  component: AdminUsersPage,
});

function getInviteStatus(
  inv: UserInvitationView,
  nowMs: number,
): { label: string; tone: "success" | "brand" | "neutral" | "danger" } {
  if (inv.acceptedAt) return { label: "수락됨", tone: "success" };
  if (inv.revokedAt) return { label: "취소됨", tone: "neutral" };
  if (new Date(inv.expiresAt).getTime() <= nowMs) return { label: "만료됨", tone: "danger" };
  return { label: "대기 중", tone: "brand" };
}

function AdminUsersPage() {
  const { tab: searchTab } = Route.useSearch();
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { crew } = useCoworkTheme();

  const inviteDialogRef = useRef<HTMLDialogElement>(null);
  const createDialogRef = useRef<HTMLDialogElement>(null);
  const rolesPanelRef = useRef<AdminRolesPanelHandle | null>(null);
  const teamsPanelRef = useRef<AdminTeamsPanelHandle | null>(null);

  const viewTab: AdminUsersTab = searchTab ?? "users";
  const setViewTab = (next: AdminUsersTab) => {
    void navigate({
      to: "/admin/users",
      search: next === "users" ? {} : { tab: next },
      replace: true,
    });
  };

  const [nowMs] = useState(() => Date.now());
  const [queryText, setQueryText] = useState("");
  const debouncedQuery = useDebouncedValue(queryText, 180);
  const [memberFilter, setMemberFilter] = useState<MemberFilter>("all");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  // 초대장 발급 상태
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRoleIds, setInviteRoleIds] = useState<Set<string>>(() => new Set());
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [createdInvite, setCreatedInvite] = useState<CreatedInvitationView | null>(null);

  // 직접 생성 상태
  const [newEmail, setNewEmail] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRoleIds, setNewRoleIds] = useState<Set<string>>(() => new Set());
  const [createError, setCreateError] = useState<string | null>(null);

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

  const createInviteMutation = useMutation({
    mutationFn: coworkApi.invitations.create,
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.invitations });
      setCreatedInvite(created);
      setInviteEmail("");
      toast.show({
        title: created.delivered
          ? `${created.invitation.email}로 초대 메일을 발송했습니다.`
          : "초대 링크를 생성했습니다. 복사해 팀원에게 전달하세요.",
        color: "success",
      });
    },
    onError: (err) => {
      setInviteError(
        err instanceof ProblemDetailsError ? err.message : "초대장 발급에 실패했습니다.",
      );
    },
  });

  const revokeInviteMutation = useMutation({
    mutationFn: (id: string) => coworkApi.invitations.revoke(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.invitations });
      toast.show({ title: "초대장을 취소했습니다.", color: "success" });
    },
  });

  const createUserMutation = useMutation({
    mutationFn: coworkApi.auth.createUser,
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.users });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.roles });
      setNewEmail("");
      setNewDisplayName("");
      setNewTitle("");
      setNewPassword("");
      setCreateError(null);
      createDialogRef.current?.close();
      toast.show({
        title: `멤버 계정 '${created.email}'를 생성했습니다.`,
        color: "success",
      });
      if (isMobile) {
        void navigate({ to: "/admin/users/$userId", params: { userId: created.id } });
      } else {
        setSelectedUserId(created.id);
      }
    },
    onError: (err) => {
      setCreateError(
        err instanceof ProblemDetailsError ? err.message : "계정 생성에 실패했습니다.",
      );
    },
  });

  const users = useMemo(() => usersQuery.data ?? [], [usersQuery.data]);
  const invitations = useMemo(() => invitationsQuery.data ?? [], [invitationsQuery.data]);
  const roles = useMemo(() => rolesQuery.data ?? [], [rolesQuery.data]);
  const assignableRoles = useMemo(
    () => roles.filter((r) => !(r.isSystem && r.slug === "owner")),
    [roles],
  );
  const teamsCount = teamsQuery.data?.items.length ?? 0;

  const pendingInvitations = useMemo(
    () =>
      invitations.filter(
        (i) => !i.acceptedAt && !i.revokedAt && new Date(i.expiresAt).getTime() > nowMs,
      ),
    [invitations, nowMs],
  );

  const filteredUsers = useMemo(() => {
    const keyword = debouncedQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (memberFilter === "active" && !u.isActive) return false;
      if (memberFilter === "inactive" && u.isActive) return false;
      if (memberFilter === "invited") return false;
      if (!keyword) return true;
      return (
        u.displayName.toLowerCase().includes(keyword) ||
        u.email.toLowerCase().includes(keyword) ||
        (u.title ?? "").toLowerCase().includes(keyword)
      );
    });
  }, [users, debouncedQuery, memberFilter]);

  const filteredInvitations = useMemo(() => {
    const keyword = debouncedQuery.trim().toLowerCase();
    const list = memberFilter === "invited" ? pendingInvitations : [];
    if (!keyword) return list;
    return list.filter((i) => i.email.toLowerCase().includes(keyword));
  }, [pendingInvitations, debouncedQuery, memberFilter]);

  const activeUser: UserView | null = useMemo(() => {
    if (isMobile || memberFilter === "invited") return null;
    if (!selectedUserId) return null;
    return users.find((u) => u.id === selectedUserId) ?? null;
  }, [isMobile, memberFilter, selectedUserId, users]);

  const openInviteDialog = () => {
    const defaultMember = roles.find((r) => r.isSystem && r.slug === "member");
    setInviteRoleIds(new Set(defaultMember ? [defaultMember.id] : []));
    setCreatedInvite(null);
    setInviteError(null);
    inviteDialogRef.current?.showModal();
  };

  const openDirectCreateDialog = () => {
    const defaultMember = roles.find((r) => r.isSystem && r.slug === "member");
    setNewRoleIds(new Set(defaultMember ? [defaultMember.id] : []));
    setCreateError(null);
    inviteDialogRef.current?.close();
    createDialogRef.current?.showModal();
  };

  const handleInviteSubmit = (e: FormEvent) => {
    e.preventDefault();
    setInviteError(null);
    createInviteMutation.mutate({
      email: inviteEmail,
      role: "member",
      roleIds: Array.from(inviteRoleIds),
    });
  };

  const handleCreateSubmit = (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    createUserMutation.mutate({
      email: newEmail,
      displayName: newDisplayName,
      title: newTitle,
      password: newPassword,
      role: "member",
      roleIds: Array.from(newRoleIds),
    });
  };

  const toggleRoleInSet = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    id: string,
    checked: boolean,
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  return (
    <Page
      crumbs={[
        { label: "운영 · 관리", to: "/admin/git" },
        { label: "멤버 · 역할 · 팀" },
      ]}
      description="멤버 프로필과 AI 토큰 한도, 다중 역할의 기능 스위치 16종, 선택적 팀 트리를 한곳에서 관리합니다."
      views={
        <Tabs
          label="멤버 역할 팀 보기"
          variant="plain"
          size="m"
          value={viewTab}
          onValueChange={(next) => setViewTab(next as AdminUsersTab)}
        >
          <TabsList>
            <TabsTab value="users">
              멤버 ({users.length}
              {pendingInvitations.length > 0 ? ` · 대기 ${pendingInvitations.length}` : ""})
            </TabsTab>
            <TabsTab value="roles">역할 ({roles.length})</TabsTab>
            <TabsTab value="teams">{teamsCount > 0 ? `팀 (${teamsCount})` : "팀"}</TabsTab>
          </TabsList>
        </Tabs>
      }
      create={
        viewTab === "roles" ? (
          <Button
            color="brand"
            variant="accent"
            size="s"
            className="cowork-header-mobile-circle"
            aria-label="새 역할"
            start={<Icon name="plus" size={18} />}
            onClick={() => rolesPanelRef.current?.openCreate()}
          >
            <span className="cowork-desktop-only">새 역할</span>
          </Button>
        ) : viewTab === "teams" ? (
          <Button
            color="brand"
            variant="accent"
            size="s"
            className="cowork-header-mobile-circle"
            aria-label="새 팀"
            start={<Icon name="plus" size={18} />}
            onClick={() => teamsPanelRef.current?.openCreate()}
          >
            <span className="cowork-desktop-only">새 팀</span>
          </Button>
        ) : (
          <Button
            color="brand"
            variant="accent"
            size="s"
            className="cowork-header-mobile-circle"
            aria-label="멤버 초대"
            start={<Icon name="plus" size={18} />}
            onClick={openInviteDialog}
          >
            <span className="cowork-desktop-only">멤버 초대</span>
          </Button>
        )
      }
    >
      {viewTab === "roles" ? (
        <AdminRolesPanel actionRef={rolesPanelRef} />
      ) : viewTab === "teams" ? (
        <AdminTeamsPanel actionRef={teamsPanelRef} />
      ) : (
        <div className="cowork-members-section">
          <TableControlBar
            searchValue={queryText}
            onSearchChange={setQueryText}
            searchPlaceholder="이름, 타이틀, 이메일 검색..."
            searchLabel="멤버 검색"
            filters={
              <TableFilterChip
                label="상태"
                icon="filter"
                value={memberFilter}
                defaultValue="all"
                options={MEMBER_FILTER_OPTIONS}
                onChange={setMemberFilter}
              />
            }
            filterGroups={[
              {
                id: "status",
                label: "상태",
                value: memberFilter,
                defaultValue: "all",
                options: MEMBER_FILTER_OPTIONS,
                onChange: (next) => setMemberFilter(next as MemberFilter),
              },
            ]}
            hasActiveFilters={Boolean(queryText.trim() || memberFilter !== "all")}
            onResetFilters={() => {
              setQueryText("");
              setMemberFilter("all");
            }}
            countLabel={
              memberFilter === "invited"
                ? `대기 ${filteredInvitations.length}건`
                : `총 ${filteredUsers.length}명`
            }
          />

          {usersQuery.isLoading ? (
            <div className="cowork-detail-loading">
              <Spinner label="멤버 목록 불러오는 중" />
            </div>
          ) : memberFilter === "invited" ? (
            filteredInvitations.length === 0 ? (
              <CoworkEmptyState
                size="s"
                kind="empty"
                title="대기 중인 초대장이 없습니다"
                description="초대 링크를 발급하면 이메일로 발송하거나 직접 복사해 전달할 수 있습니다."
                actions={
                  <Button color="brand" variant="accent" size="s" onClick={openInviteDialog}>
                    멤버 초대하기
                  </Button>
                }
              />
            ) : (
              <div className="cowork-flat-list" role="list" aria-label="초대 대기 목록">
                {filteredInvitations.map((inv) => {
                  const status = getInviteStatus(inv, nowMs);
                  return (
                    <div key={inv.id} role="listitem" className="cowork-flat-row">
                      <div className="cowork-flat-row-main">
                        <div className="cowork-flat-row-title">
                          <span className="cowork-mono">{inv.email}</span>
                          <StatusDotBadge color={status.tone}>{status.label}</StatusDotBadge>
                        </div>
                        <div className="cowork-flat-row-sub">
                          {formatRelativeDate(inv.createdAt)} 발급 · 만료{" "}
                          {formatRelativeDate(inv.expiresAt)}
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="plain"
                        color="danger"
                        size="xs"
                        loading={revokeInviteMutation.isPending}
                        onClick={() => revokeInviteMutation.mutate(inv.id)}
                      >
                        취소
                      </Button>
                    </div>
                  );
                })}
              </div>
            )
          ) : filteredUsers.length === 0 ? (
            <CoworkEmptyState
              size="s"
              kind={queryText.trim() ? "search" : "empty"}
              title={queryText.trim() ? "검색 결과가 없습니다" : "등록된 멤버가 없습니다"}
            />
          ) : (
            <div className="cowork-split-directory" data-has-detail={activeUser ? "" : undefined}>
              <div className="cowork-flat-list" role="list" aria-label="멤버 목록">
                {filteredUsers.map((u) => {
                  const isSelected = activeUser?.id === u.id;
                  const roleBadges = u.roles ?? [];
                  const primaryTeam = (u.teams ?? []).find((t) => t.isPrimary);
                  const aiStatus = u.aiUsage?.status;
                  return (
                    <button
                      key={u.id}
                      type="button"
                      role="listitem"
                      className="cowork-flat-row"
                      data-selected={isSelected ? "" : undefined}
                      onClick={() => {
                        if (isMobile) {
                          void navigate({ to: "/admin/users/$userId", params: { userId: u.id } });
                        } else {
                          setSelectedUserId(u.id);
                        }
                      }}
                    >
                      <Avatar
                        src={avatarPresetDataUri({ crew, seed: u.id })}
                        name={u.displayName}
                        size="s"
                        color={u.isActive ? "brand" : "neutral"}
                      />
                      <div className="cowork-flat-row-main">
                        <div className="cowork-flat-row-title">
                          <span>{u.displayName}</span>
                          {u.title ? <span className="cowork-member-title">{u.title}</span> : null}
                          {!u.isActive ? (
                            <Badge color="neutral" size="xs">
                              비활성
                            </Badge>
                          ) : null}
                          {aiStatus === "blocked" || aiStatus === "warn_100" ? (
                            <Badge color="danger" size="xs">
                              한도 초과
                            </Badge>
                          ) : aiStatus === "warn_80" ? (
                            <Badge color="warning" size="xs">
                              80%+
                            </Badge>
                          ) : null}
                        </div>
                        <div className="cowork-flat-row-sub">
                          <span className="cowork-mono">{u.email}</span>
                          {roleBadges.length > 0 ? (
                            <span> · {roleBadges.map((r) => r.name).join(", ")}</span>
                          ) : null}
                          {u.teamsEnabled && primaryTeam ? (
                            <span> · {primaryTeam.name}</span>
                          ) : null}
                        </div>
                      </div>
                      <Icon name="chevron-right" size={15} />
                    </button>
                  );
                })}
              </div>

              {activeUser ? (
                <div className="cowork-split-detail">
                  <AdminMemberDetail
                    userId={activeUser.id}
                    compactHeader
                    onClose={() => setSelectedUserId(null)}
                  />
                </div>
              ) : null}
            </div>
          )}
        </div>
      )}

      {/* 멤버 초대 모달 (다중 역할 선택 + 직접 생성 전환 링크) */}
      <ModalDialog id="create-invite-dialog" ref={inviteDialogRef} size="m" label="멤버 초대">
        <form className="cowork-dialog-content" onSubmit={handleInviteSubmit}>
          <div className="cowork-row-between">
            <h2 className="cowork-dialog-title">멤버 초대 링크 발급</h2>
            <Button
              type="button"
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => inviteDialogRef.current?.close()}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>
          {inviteError ? (
            <Callout color="danger" size="s" role="alert">
              <p>{inviteError}</p>
            </Callout>
          ) : null}

          {createdInvite ? (
            <div className="cowork-stack-m">
              <Callout color="success" size="s">
                <p>
                  {createdInvite.delivered
                    ? `${createdInvite.invitation.email}로 초대 메일을 발송했습니다.`
                    : "SMTP가 비활성 상태입니다. 아래 링크를 복사해 팀원에게 전달하세요."}
                </p>
              </Callout>
              <Field label="초대 수락 링크 (7일 유효)">
                <div className="cowork-row" style={{ gap: "8px" }}>
                  <TextField
                    variant="filled"
                    value={createdInvite.inviteUrl}
                    readOnly
                    className="cowork-mono"
                    style={{ flex: 1 }}
                  />
                  <Button
                    type="button"
                    variant="accent"
                    color="brand"
                    size="s"
                    start={<Icon name="copy" size={14} />}
                    onClick={() => {
                      void navigator.clipboard.writeText(createdInvite.inviteUrl);
                      toast.show({ title: "초대 링크를 복사했습니다.", color: "success" });
                    }}
                  >
                    복사
                  </Button>
                </div>
              </Field>
              <div className="cowork-linear-footer">
                <Button
                  type="button"
                  variant="plain"
                  size="s"
                  onClick={() => setCreatedInvite(null)}
                >
                  다른 멤버 초대
                </Button>
                <Button
                  type="button"
                  variant="filled"
                  size="s"
                  onClick={() => inviteDialogRef.current?.close()}
                >
                  닫기
                </Button>
              </div>
            </div>
          ) : (
            <>
              <FieldGroup>
                <Field label="초대할 이메일" required>
                  <TextField
                    variant="filled"
                    type="email"
                    placeholder="newcomer@example.com"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    required
                  />
                </Field>
                <Field label="부여할 역할 (다중 선택)">
                  <div className="cowork-role-check-list">
                    {assignableRoles.map((r) => (
                      <label key={r.id} className="cowork-role-check-row">
                        <Checkbox
                          checked={inviteRoleIds.has(r.id)}
                          onChange={(e) =>
                            toggleRoleInSet(setInviteRoleIds, r.id, e.target.checked)
                          }
                        />
                        <span>{r.name}</span>
                        <span className="cowork-muted cowork-mono">@{r.slug}</span>
                      </label>
                    ))}
                  </div>
                </Field>
              </FieldGroup>
              <div className="cowork-linear-footer">
                <Button
                  type="button"
                  variant="plain"
                  size="s"
                  onClick={openDirectCreateDialog}
                >
                  비밀번호로 직접 생성
                </Button>
                <div className="cowork-row">
                  <Button
                    type="button"
                    variant="plain"
                    size="s"
                    onClick={() => inviteDialogRef.current?.close()}
                  >
                    취소
                  </Button>
                  <Button
                    type="submit"
                    color="brand"
                    variant="accent"
                    size="s"
                    loading={createInviteMutation.isPending}
                  >
                    초대장 발급
                  </Button>
                </div>
              </div>
            </>
          )}
        </form>
      </ModalDialog>

      {/* 직접 계정 생성 모달 */}
      <ModalDialog id="create-user-dialog" ref={createDialogRef} size="m" label="멤버 계정 생성">
        <form className="cowork-dialog-content" onSubmit={handleCreateSubmit}>
          <div className="cowork-row-between">
            <h2 className="cowork-dialog-title">멤버 계정 직접 생성</h2>
            <Button
              type="button"
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => createDialogRef.current?.close()}
            >
              <Icon name="close" size={16} />
            </Button>
          </div>
          {createError ? (
            <Callout color="danger" size="s" role="alert">
              <p>{createError}</p>
            </Callout>
          ) : null}
          <FieldGroup>
            <div className="cowork-form-grid-2">
              <Field label="표시 이름" required>
                <TextField
                  variant="filled"
                  placeholder="예: 홍길동"
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                  required
                />
              </Field>
              <Field label="타이틀 (선택)">
                <TextField
                  variant="filled"
                  placeholder="예: 백엔드 엔지니어"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                />
              </Field>
            </div>
            <Field label="이메일" required>
              <TextField
                variant="filled"
                type="email"
                placeholder="member@example.com"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                required
              />
            </Field>
            <Field label="초기 비밀번호" description="최소 12자 이상" required>
              <TextField
                variant="filled"
                type="password"
                minLength={12}
                placeholder="12자 이상 입력"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </Field>
            <Field label="부여할 역할">
              <div className="cowork-role-check-list">
                {assignableRoles.map((r) => (
                  <label key={r.id} className="cowork-role-check-row">
                    <Checkbox
                      checked={newRoleIds.has(r.id)}
                      onChange={(e) => toggleRoleInSet(setNewRoleIds, r.id, e.target.checked)}
                    />
                    <span>{r.name}</span>
                    <span className="cowork-muted cowork-mono">@{r.slug}</span>
                  </label>
                ))}
              </div>
            </Field>
          </FieldGroup>
          <div className="cowork-linear-footer">
            <span />
            <div className="cowork-row">
              <Button
                type="button"
                variant="plain"
                size="s"
                onClick={() => createDialogRef.current?.close()}
              >
                취소
              </Button>
              <Button
                type="submit"
                color="brand"
                variant="accent"
                size="s"
                loading={createUserMutation.isPending}
              >
                계정 생성
              </Button>
            </div>
          </div>
        </form>
      </ModalDialog>
    </Page>
  );
}
