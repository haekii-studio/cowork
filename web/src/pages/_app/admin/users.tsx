import { useMemo, useRef, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Avatar,
  Button,
  Callout,
  Field,
  FieldGroup,
  ModalDialog,
  Select,
  Spinner,
  Table,
  TableSortButton,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { UserRole, UserView } from "@/shared/api/types";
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

function AdminUsersPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { avatarStyle } = useDenTheme();
  const createDialogRef = useRef<HTMLDialogElement>(null);

  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("member");
  const [formError, setFormError] = useState<string | null>(null);
  const [queryText, setQueryText] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>("all");
  const [sortBy, setSortBy] = useState<UserSort>("created_desc");

  const usersQuery = useQuery({
    queryKey: denQueryKeys.users,
    queryFn: () => denApi.auth.listUsers(),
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

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    createMutation.mutate({ email, displayName, password, role });
  };

  const users = usersQuery.data ?? [];

  return (
    <Page
      crumbs={[
        { label: "운영 · 관리", to: "/admin/governance" },
        { label: "사용자 관리" },
      ]}
      description="조직 팀원 계정을 발급하고 owner · admin · member 역할을 관리합니다."
      create={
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
          <span className="den-desktop-only">팀원 계정 생성</span>
        </Button>
      }
    >
      {usersQuery.isLoading ? (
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
          onCopyEmail={(addr) => {
            void navigator.clipboard.writeText(addr);
            toast.show({ title: `'${addr}' 복사됨`, color: "success" });
          }}
        />
      )}

      <ModalDialog
        id="create-user-dialog"
        ref={createDialogRef}
        size="m"
        label="팀원 계정 생성"
      >
        <form className="den-dialog-content" onSubmit={handleSubmit}>
          <div className="den-row-between">
            <h2 className="den-dialog-title">팀원 계정 생성</h2>
            <Button type="button" variant="plain" size="xs" aria-label="닫기" onClick={() => createDialogRef.current?.close()}>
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
                <Select variant="filled" value={role} onChange={(e) => setRole(e.target.value as UserRole)}>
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
              <Button type="button" variant="plain" size="s" onClick={() => createDialogRef.current?.close()}>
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
                        src={avatarPresetDataUri({ style: avatarStyle, seed: u.email })}
                        name={u.displayName}
                        size="m"
                        shape="rounded"
                        color={isAdminRole(u.role) ? "brand" : "neutral"}
                      />
                      <div className="den-table-entity-text">
                        <div className="den-table-title">{u.displayName}</div>
                        <div className="den-table-sub">{u.email}</div>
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
