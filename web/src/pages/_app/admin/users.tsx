import { useMemo, useRef, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Avatar,
  Badge,
  Button,
  Callout,
  Field,
  FieldGroup,
  ModalDialog,
  Select,
  Spinner,
  Table,
  TableSortButton,
  Tabs,
  TabsList,
  TabsTab,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import { AdminGroupsPanel, type AdminGroupsPanelHandle } from "@/features/admin/admin-groups-panel";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  CreatedInvitationView,
  UserInvitationView,
  UserRole,
  UserView,
} from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { getRoleLabel, isAdminRole } from "@/shared/lib/permissions";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import { StatusDotBadge } from "@/shared/ui/status-badge";
import {
  TableControlBar,
  TableFilterChip,
  TableRowMenu,
  TableSortMenu,
} from "@/shared/ui/table-controls";

export const Route = createFileRoute("/_app/admin/users")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { tab?: "users" | "invitations" | "groups" } =>
    search.tab === "users" || search.tab === "invitations" || search.tab === "groups"
      ? { tab: search.tab }
      : {},
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.users,
        queryFn: () => denApi.auth.listUsers(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.invitations,
        queryFn: () => denApi.invitations.list(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.groups,
        queryFn: () => denApi.groups.list(),
      }),
    ]),
  component: AdminUsersPage,
});

const ROLE_FILTER_OPTIONS = [
  { value: "all", label: "전체" },
  { value: "owner", label: "소유자" },
  { value: "admin", label: "관리자" },
  { value: "member", label: "팀원" },
] as const;

const ACTIVE_FILTER_OPTIONS = [
  { value: "all", label: "전체" },
  { value: "active", label: "활성" },
  { value: "inactive", label: "비활성" },
] as const;

const USER_SORT_OPTIONS = [
  { value: "created_desc", label: "최근 가입순" },
  { value: "name_asc", label: "이름 가나다순" },
  { value: "name_desc", label: "이름 역순" },
] as const;

type RoleFilter = (typeof ROLE_FILTER_OPTIONS)[number]["value"];
type ActiveFilter = (typeof ACTIVE_FILTER_OPTIONS)[number]["value"];
type UserSort = (typeof USER_SORT_OPTIONS)[number]["value"];

function getInviteStatus(
  inv: UserInvitationView,
  nowMs: number,
): {
  label: string;
  tone: "success" | "brand" | "neutral" | "danger";
} {
  if (inv.acceptedAt) return { label: "수락됨", tone: "success" };
  if (inv.revokedAt) return { label: "취소됨", tone: "neutral" };
  if (new Date(inv.expiresAt).getTime() <= nowMs) return { label: "만료됨", tone: "danger" };
  return { label: "대기 중", tone: "brand" };
}

function AdminUsersPage() {
  const { tab: searchTab } = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { avatarStyle } = useDenTheme();
  const createDialogRef = useRef<HTMLDialogElement>(null);
  const inviteDialogRef = useRef<HTMLDialogElement>(null);
  const groupsPanelRef = useRef<AdminGroupsPanelHandle | null>(null);

  const viewTab: "users" | "invitations" | "groups" = searchTab ?? "users";
  const setViewTab = (next: "users" | "invitations" | "groups") => {
    void navigate({
      to: "/admin/users",
      search: next === "users" ? {} : { tab: next },
      replace: true,
    });
  };
  const [nowMs] = useState(() => Date.now());

  // 직접 생성 상태
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("member");
  const [formError, setFormError] = useState<string | null>(null);

  // 초대장 발급 상태
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<UserRole>("member");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [createdInvite, setCreatedInvite] = useState<CreatedInvitationView | null>(null);

  const [queryText, setQueryText] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>("all");
  const [sortBy, setSortBy] = useState<UserSort>("created_desc");

  const usersQuery = useQuery({
    queryKey: denQueryKeys.users,
    queryFn: () => denApi.auth.listUsers(),
  });

  const invitationsQuery = useQuery({
    queryKey: denQueryKeys.invitations,
    queryFn: () => denApi.invitations.list(),
  });

  const groupsQuery = useQuery({
    queryKey: denQueryKeys.groups,
    queryFn: () => denApi.groups.list(),
  });

  const createMutation = useMutation({
    mutationFn: denApi.auth.createUser,
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.users });
      setEmail("");
      setDisplayName("");
      setPassword("");
      setRole("member");
      createDialogRef.current?.close();
      toast.show({
        title: `팀원 계정 '${created.email}'를 생성했습니다.`,
        color: "success",
      });
    },
    onError: (err) => {
      setFormError(err instanceof ProblemDetailsError ? err.message : "계정 생성에 실패했습니다.");
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ userId, isActive }: { userId: string; isActive: boolean }) =>
      denApi.auth.updateUserStatus(userId, isActive),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.users });
      toast.show({
        title: updated.isActive
          ? `'${updated.displayName}' 계정을 다시 활성화했습니다.`
          : `'${updated.displayName}' 계정을 비활성화하고 연결된 앱 토큰을 폐기했습니다.`,
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "계정 상태 변경에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const createInviteMutation = useMutation({
    mutationFn: denApi.invitations.create,
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.invitations });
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
      setInviteError(err instanceof ProblemDetailsError ? err.message : "초대장 발급에 실패했습니다.");
    },
  });

  const revokeInviteMutation = useMutation({
    mutationFn: (id: string) => denApi.invitations.revoke(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.invitations });
      toast.show({ title: "초대장을 취소했습니다.", color: "success" });
    },
  });

  const revokeUserSessionsMutation = useMutation({
    mutationFn: (userId: string) => denApi.auth.revokeUserSessions(userId),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.users });
      toast.show({
        title:
          res.revokedCount > 0
            ? `활성 기기 ${res.revokedCount}대의 세션을 모두 종료했습니다.`
            : "활성 기기 세션이 없습니다.",
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "세션 종료에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    createMutation.mutate({ email, displayName, password, role });
  };

  const handleInviteSubmit = (e: FormEvent) => {
    e.preventDefault();
    setInviteError(null);
    createInviteMutation.mutate({ email: inviteEmail, role: inviteRole });
  };

  const users = usersQuery.data ?? [];
  const invitations = invitationsQuery.data ?? [];
  const groupsCount = groupsQuery.data?.length ?? 0;
  const pendingInviteCount = invitations.filter(
    (i) => !i.acceptedAt && !i.revokedAt && new Date(i.expiresAt).getTime() > nowMs,
  ).length;

  return (
    <Page
      crumbs={[
        { label: "운영 · 관리", to: "/admin/git" },
        { label: "멤버 · 그룹" },
      ]}
      description="팀원 계정, 초대 링크, 그리고 인앱 권한·알림 대상 지정을 위한 평면 그룹을 한곳에서 관리합니다."
      views={
        <Tabs
          label="멤버 및 그룹 보기"
          variant="plain"
          size="m"
          value={viewTab}
          onValueChange={(next) => setViewTab(next as "users" | "invitations" | "groups")}
        >
          <TabsList>
            <TabsTab value="users">팀원 ({users.length})</TabsTab>
            <TabsTab value="invitations">
              초대장{pendingInviteCount > 0 ? ` (${pendingInviteCount})` : ""}
            </TabsTab>
            <TabsTab value="groups">그룹 ({groupsCount})</TabsTab>
          </TabsList>
        </Tabs>
      }
      actions={
        viewTab === "groups" ? null : (
          <Button
            variant="outlined"
            size="s"
            className="den-header-mobile-circle"
            aria-label="초대 링크 발급"
            title="초대 링크 발급"
            start={<Icon name="inbox" size={16} />}
            onClick={() => {
              setCreatedInvite(null);
              setInviteError(null);
              inviteDialogRef.current?.showModal();
            }}
          >
            <span className="den-desktop-only">초대 링크 발급</span>
          </Button>
        )
      }
      create={
        viewTab === "groups" ? (
          <Button
            color="brand"
            variant="accent"
            size="s"
            className="den-header-mobile-circle"
            aria-label="새 그룹 만들기"
            title="새 그룹 만들기"
            start={<Icon name="plus" size={18} />}
            onClick={() => groupsPanelRef.current?.openCreate()}
          >
            <span className="den-desktop-only">새 그룹 만들기</span>
          </Button>
        ) : (
          <Button
            color="brand"
            variant="accent"
            size="s"
            className="den-header-mobile-circle"
            aria-label="팀원 계정 생성"
            title="팀원 계정 생성"
            start={<Icon name="plus" size={18} />}
            onClick={() => createDialogRef.current?.showModal()}
          >
            <span className="den-desktop-only">계정 생성</span>
          </Button>
        )
      }
    >
      {viewTab === "groups" ? (
        <AdminGroupsPanel actionRef={groupsPanelRef} />
      ) : viewTab === "users" ? (
        usersQuery.isLoading ? (
          <Spinner label="사용자 목록 불러오는 중" />
        ) : users.length === 0 ? (
          <DenEmptyState stage kind="empty" title="등록된 사용자가 없습니다" />
        ) : (
          <UsersTableSection
            users={users}
            avatarStyle={avatarStyle}
            queryText={queryText}
            onQueryChange={setQueryText}
            roleFilter={roleFilter}
            onRoleFilterChange={setRoleFilter}
            activeFilter={activeFilter}
            onActiveFilterChange={setActiveFilter}
            sortBy={sortBy}
            onSortChange={setSortBy}
            onToggleActive={(u) =>
              statusMutation.mutate({ userId: u.id, isActive: !u.isActive })
            }
            onRevokeAllSessions={(u) => revokeUserSessionsMutation.mutate(u.id)}
            onCopyEmail={(addr) => {
              void navigator.clipboard.writeText(addr);
              toast.show({ title: `'${addr}' 복사됨`, color: "success" });
            }}
          />
        )
      ) : invitationsQuery.isLoading ? (
        <Spinner label="초대장 목록 불러오는 중" />
      ) : (
        <div className="den-table-canvas">
          <Table size="m">
            <thead>
              <tr>
                <th scope="col">초대 이메일</th>
                <th scope="col">역할</th>
                <th scope="col">상태</th>
                <th scope="col" data-align="end">
                  만료
                </th>
                <th scope="col" className="den-table-action-col" aria-label="작업" />
              </tr>
            </thead>
            <tbody>
              {invitations.length === 0 ? (
                <tr className="den-table-empty-row">
                  <td colSpan={5} className="den-table-empty-cell">
                    <DenEmptyState
                      size="s"
                      kind="empty"
                      title="발급된 초대장이 없습니다"
                      description="이메일로 초대장을 발급하면 SMTP로 메일을 보내거나 초대 링크를 복사해 전달할 수 있습니다."
                      actions={
                        <Button
                          variant="accent"
                          color="brand"
                          size="s"
                          onClick={() => {
                            setCreatedInvite(null);
                            inviteDialogRef.current?.showModal();
                          }}
                        >
                          첫 초대장 발급
                        </Button>
                      }
                    />
                  </td>
                </tr>
              ) : (
                invitations.map((inv) => {
                  const status = getInviteStatus(inv, nowMs);
                  const canRevoke = status.label === "대기 중";
                  return (
                    <tr key={inv.id}>
                      <td>
                        <div className="den-table-entity-text">
                          <div className="den-table-title den-mono">{inv.email}</div>
                          <div className="den-table-sub">
                            {formatRelativeDate(inv.createdAt)} 발급
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="den-table-cat">{getRoleLabel(inv.role)}</span>
                      </td>
                      <td>
                        <StatusDotBadge color={status.tone}>{status.label}</StatusDotBadge>
                      </td>
                      <td data-align="end">
                        <span
                          className="den-table-meta-rest"
                          title={formatFullDateTime(inv.expiresAt)}
                        >
                          {formatRelativeDate(inv.expiresAt)}
                        </span>
                      </td>
                      <td className="den-table-action-col">
                        {canRevoke ? (
                          <Button
                            variant="plain"
                            color="danger"
                            size="xs"
                            loading={revokeInviteMutation.isPending}
                            onClick={() => revokeInviteMutation.mutate(inv.id)}
                          >
                            취소
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </Table>
        </div>
      )}

      {/* 초대 링크 발급 모달 */}
      <ModalDialog
        id="create-invite-dialog"
        ref={inviteDialogRef}
        size="m"
        label="팀원 초대장 발급"
      >
        <form className="den-dialog-content" onSubmit={handleInviteSubmit}>
          <div className="den-row-between">
            <h2 className="den-dialog-title">팀원 초대 링크 발급</h2>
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
            <div className="den-stack-m">
              <Callout color="success" size="s">
                <p>
                  {createdInvite.delivered
                    ? `${createdInvite.invitation.email}로 초대 메일을 발송했습니다.`
                    : "SMTP가 비활성 상태이므로 아래 초대 링크를 복사해 팀원에게 직접 전달하세요."}
                </p>
              </Callout>
              <Field label="초대 수락 링크 (7일 유효)">
                <div className="den-row" style={{ gap: "8px" }}>
                  <TextField
                    variant="filled"
                    value={createdInvite.inviteUrl}
                    readOnly
                    className="den-mono"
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
              <div className="den-linear-footer">
                <Button
                  type="button"
                  variant="plain"
                  size="s"
                  onClick={() => setCreatedInvite(null)}
                >
                  다른 팀원 초대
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
                <div className="den-form-grid-2">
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
                  <Field label="초기 역할">
                    <Select
                      variant="filled"
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as UserRole)}
                    >
                      <option value="member">팀원</option>
                      <option value="admin">관리자</option>
                    </Select>
                  </Field>
                </div>
              </FieldGroup>
              <div className="den-linear-footer">
                <Badge variant="outlined" size="xs">
                  초대 수락 시 본인 비밀번호를 설정해 합류합니다
                </Badge>
                <div className="den-row">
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
      <ModalDialog
        id="create-user-dialog"
        ref={createDialogRef}
        size="m"
        label="팀원 계정 생성"
      >
        <form className="den-dialog-content" onSubmit={handleSubmit}>
          <div className="den-row-between">
            <h2 className="den-dialog-title">팀원 계정 생성</h2>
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
          {formError ? (
            <Callout color="danger" size="s" role="alert">
              <p>{formError}</p>
            </Callout>
          ) : null}
          <FieldGroup>
            <div className="den-form-grid-2">
              <Field label="표시 이름" required>
                <TextField
                  variant="filled"
                  placeholder="예: 홍길동"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                />
              </Field>
              <Field label="역할">
                <Select
                  variant="filled"
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                >
                  <option value="member">팀원</option>
                  <option value="admin">관리자</option>
                  <option value="owner">오너</option>
                </Select>
              </Field>
            </div>
            <Field label="이메일" required>
              <TextField
                variant="filled"
                type="email"
                placeholder="member@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </Field>
            <Field label="초기 비밀번호" description="최소 12자 이상" required>
              <TextField
                variant="filled"
                type="password"
                minLength={12}
                placeholder="12자 이상 입력"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </Field>
          </FieldGroup>
          <div className="den-linear-footer">
            <span />
            <div className="den-row">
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
                loading={createMutation.isPending}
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

interface UsersTableSectionProps {
  users: UserView[];
  avatarStyle: Parameters<typeof avatarPresetDataUri>[0]["style"];
  queryText: string;
  onQueryChange: (value: string) => void;
  roleFilter: RoleFilter;
  onRoleFilterChange: (value: RoleFilter) => void;
  activeFilter: ActiveFilter;
  onActiveFilterChange: (value: ActiveFilter) => void;
  sortBy: UserSort;
  onSortChange: (value: UserSort) => void;
  onToggleActive: (user: UserView) => void;
  onRevokeAllSessions: (user: UserView) => void;
  onCopyEmail: (email: string) => void;
}

function UsersTableSection({
  users,
  avatarStyle,
  queryText,
  onQueryChange,
  roleFilter,
  onRoleFilterChange,
  activeFilter,
  onActiveFilterChange,
  sortBy,
  onSortChange,
  onToggleActive,
  onRevokeAllSessions,
  onCopyEmail,
}: UsersTableSectionProps) {
  const debouncedQuery = useDebouncedValue(queryText, 200);

  const filtered = useMemo(() => {
    const keyword = debouncedQuery.trim().toLowerCase();
    const list = users.filter((u) => {
      if (roleFilter !== "all" && u.role !== roleFilter) return false;
      if (activeFilter === "active" && !u.isActive) return false;
      if (activeFilter === "inactive" && u.isActive) return false;
      if (!keyword) return true;
      return (
        u.displayName.toLowerCase().includes(keyword) || u.email.toLowerCase().includes(keyword)
      );
    });
    const copy = [...list];
    copy.sort((a, b) => {
      if (sortBy === "name_asc") return a.displayName.localeCompare(b.displayName, "ko");
      if (sortBy === "name_desc") return b.displayName.localeCompare(a.displayName, "ko");
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    return copy;
  }, [users, debouncedQuery, roleFilter, activeFilter, sortBy]);

  const hasActiveFilters = Boolean(
    queryText.trim() || roleFilter !== "all" || activeFilter !== "all",
  );
  const resetFilters = () => {
    onQueryChange("");
    onRoleFilterChange("all");
    onActiveFilterChange("all");
  };

  const countLabel =
    filtered.length === users.length
      ? `총 ${users.length}명`
      : `${filtered.length} / ${users.length}명`;

  return (
    <>
      <TableControlBar
        searchValue={queryText}
        onSearchChange={onQueryChange}
        searchPlaceholder="이름, 이메일 검색..."
        searchLabel="팀원 검색"
        filters={
          <>
            <TableFilterChip
              label="역할"
              icon="filter"
              value={roleFilter}
              defaultValue="all"
              options={ROLE_FILTER_OPTIONS}
              onChange={onRoleFilterChange}
            />
            <TableFilterChip
              label="상태"
              value={activeFilter}
              defaultValue="all"
              options={ACTIVE_FILTER_OPTIONS}
              onChange={onActiveFilterChange}
            />
          </>
        }
        filterGroups={[
          {
            id: "role",
            label: "역할",
            value: roleFilter,
            defaultValue: "all",
            options: ROLE_FILTER_OPTIONS,
            onChange: (next) => onRoleFilterChange(next as RoleFilter),
          },
          {
            id: "active",
            label: "상태",
            value: activeFilter,
            defaultValue: "all",
            options: ACTIVE_FILTER_OPTIONS,
            onChange: (next) => onActiveFilterChange(next as ActiveFilter),
          },
        ]}
        sortGroup={{
          value: sortBy,
          defaultValue: "created_desc",
          options: USER_SORT_OPTIONS,
          onChange: (next) => onSortChange(next as UserSort),
        }}
        resultCount={filtered.length}
        resultUnit="명"
        hasActiveFilters={hasActiveFilters}
        onResetFilters={resetFilters}
        countLabel={countLabel}
        sort={
          <TableSortMenu
            value={sortBy}
            options={USER_SORT_OPTIONS}
            onChange={onSortChange}
            ariaLabel="팀원 정렬"
          />
        }
      />

      <div className="den-table-canvas">
        <Table size="m">
          <thead>
            <tr>
              <th
                scope="col"
                aria-sort={
                  sortBy === "name_asc"
                    ? "ascending"
                    : sortBy === "name_desc"
                      ? "descending"
                      : "none"
                }
              >
                <TableSortButton
                  onClick={() => onSortChange(sortBy === "name_asc" ? "name_desc" : "name_asc")}
                >
                  팀원
                </TableSortButton>
              </th>
              <th scope="col">역할</th>
              <th scope="col">상태</th>
              <th
                scope="col"
                data-align="end"
                aria-sort={sortBy === "created_desc" ? "descending" : "none"}
              >
                <TableSortButton onClick={() => onSortChange("created_desc")}>가입</TableSortButton>
              </th>
              <th scope="col" className="den-table-action-col" aria-label="작업" />
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr className="den-table-empty-row">
                <td colSpan={5} className="den-table-empty-cell">
                  <DenEmptyState
                    size="s"
                    kind="search"
                    title="조건에 맞는 팀원이 없습니다"
                    description="검색어나 역할·상태 필터를 조정해 보세요."
                    actions={
                      <Button variant="filled" size="s" onClick={resetFilters}>
                        필터 초기화
                      </Button>
                    }
                  />
                </td>
              </tr>
            ) : (
              filtered.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="den-table-entity">
                      <Avatar
                        src={avatarPresetDataUri({ style: avatarStyle, seed: u.id })}
                        name={u.displayName}
                        size="m"
                        shape="rounded"
                        color={isAdminRole(u.role) ? "brand" : "neutral"}
                      />
                      <div className="den-table-entity-text">
                        <div className="den-table-title">{u.displayName}</div>
                        <div className="den-table-sub">
                          {u.email}
                          {typeof u.activeSessionCount === "number"
                            ? ` · 기기 ${u.activeSessionCount}/5`
                            : ""}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className="den-table-cat">{getRoleLabel(u.role)}</span>
                  </td>
                  <td>
                    <StatusDotBadge color={u.isActive ? "success" : "neutral"}>
                      {u.isActive ? "활성" : "비활성"}
                    </StatusDotBadge>
                  </td>
                  <td data-align="end">
                    <span
                      className="den-table-meta-rest"
                      title={formatFullDateTime(u.createdAt)}
                    >
                      {formatRelativeDate(u.createdAt)}
                    </span>
                  </td>
                  <td className="den-table-action-col">
                    <div className="den-table-more-wrap">
                      <TableRowMenu
                        label={`${u.displayName} 작업 메뉴`}
                        items={[
                          {
                            id: "copy-email",
                            label: "이메일 복사",
                            icon: "copy",
                            onSelect: () => onCopyEmail(u.email),
                          },
                          ...(u.activeSessionCount && u.activeSessionCount > 0
                            ? [
                                {
                                  id: "revoke-sessions",
                                  label: `모든 기기 로그아웃 (${u.activeSessionCount}대)`,
                                  icon: "logout" as const,
                                  danger: true,
                                  onSelect: () => onRevokeAllSessions(u),
                                },
                              ]
                            : []),
                          ...(u.role !== "owner"
                            ? [
                                {
                                  id: "toggle-active",
                                  label: u.isActive ? "계정 비활성화 · 토큰 폐기" : "계정 재활성화",
                                  icon: "lock" as const,
                                  danger: u.isActive,
                                  onSelect: () => onToggleActive(u),
                                },
                              ]
                            : []),
                        ]}
                      />
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </Table>
      </div>
    </>
  );
}
