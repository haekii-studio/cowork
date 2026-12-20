import { useMemo, useRef, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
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
  Table,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { ProblemDetailsError } from "@/shared/api/http";
import type { GroupView } from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { useDebouncedValue } from "@/shared/lib/use-debounced-value";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import { TableControlBar, TableRowMenu } from "@/shared/ui/table-controls";

export const Route = createFileRoute("/_app/admin/groups")({
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.groups,
        queryFn: () => denApi.groups.list(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.users,
        queryFn: () => denApi.auth.listUsers(),
      }),
    ]),
  component: AdminGroupsPage,
});

function AdminGroupsPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { avatarStyle } = useDenTheme();

  const editorDialogRef = useRef<HTMLDialogElement>(null);
  const membersDialogRef = useRef<HTMLDialogElement>(null);

  const [queryText, setQueryText] = useState("");
  const debouncedQuery = useDebouncedValue(queryText, 200);

  const [editingGroup, setEditingGroup] = useState<GroupView | null>(null);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const [memberTarget, setMemberTarget] = useState<GroupView | null>(null);
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(new Set());
  const [memberSearch, setMemberSearch] = useState("");

  const [deleteTarget, setDeleteTarget] = useState<GroupView | null>(null);

  const groupsQuery = useQuery({
    queryKey: denQueryKeys.groups,
    queryFn: () => denApi.groups.list(),
  });

  const usersQuery = useQuery({
    queryKey: denQueryKeys.users,
    queryFn: () => denApi.auth.listUsers(),
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (editingGroup) {
        return denApi.groups.update(editingGroup.id, { name, description });
      }
      return denApi.groups.create({ slug, name, description });
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.groups });
      editorDialogRef.current?.close();
      toast.show({
        title: editingGroup
          ? `그룹 '${saved.name}'을 수정했습니다.`
          : `그룹 '${saved.name}'을 생성했습니다.`,
        color: "success",
      });
    },
    onError: (err) => {
      setFormError(err instanceof ProblemDetailsError ? err.message : "그룹 저장에 실패했습니다.");
    },
  });

  const membersMutation = useMutation({
    mutationFn: ({ id, userIds }: { id: string; userIds: string[] }) =>
      denApi.groups.replaceMembers(id, userIds),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.groups });
      membersDialogRef.current?.close();
      toast.show({
        title: `'${updated.name}' 구성원 ${updated.memberCount}명을 저장했습니다.`,
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "구성원 저장에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => denApi.groups.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.groups });
      setDeleteTarget(null);
      toast.show({ title: "그룹을 삭제했습니다.", color: "success" });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "그룹 삭제에 실패했습니다.",
        color: "danger",
      });
    },
  });

  const openCreate = () => {
    setEditingGroup(null);
    setSlug("");
    setName("");
    setDescription("");
    setFormError(null);
    editorDialogRef.current?.showModal();
  };

  const openEdit = (group: GroupView) => {
    setEditingGroup(group);
    setSlug(group.slug);
    setName(group.name);
    setDescription(group.description);
    setFormError(null);
    editorDialogRef.current?.showModal();
  };

  const openMembers = (group: GroupView) => {
    setMemberTarget(group);
    setSelectedUserIds(new Set(group.memberIds));
    setMemberSearch("");
    membersDialogRef.current?.showModal();
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    saveMutation.mutate();
  };

  const groups = useMemo(() => groupsQuery.data ?? [], [groupsQuery.data]);
  const users = useMemo(() => usersQuery.data ?? [], [usersQuery.data]);

  const filteredGroups = useMemo(() => {
    const keyword = debouncedQuery.trim().toLowerCase();
    if (!keyword) return groups;
    return groups.filter(
      (g) =>
        g.name.toLowerCase().includes(keyword) ||
        g.slug.toLowerCase().includes(keyword) ||
        g.description.toLowerCase().includes(keyword),
    );
  }, [groups, debouncedQuery]);

  const filteredUsers = useMemo(() => {
    const keyword = memberSearch.trim().toLowerCase();
    if (!keyword) return users;
    return users.filter(
      (u) =>
        u.displayName.toLowerCase().includes(keyword) || u.email.toLowerCase().includes(keyword),
    );
  }, [users, memberSearch]);

  const toggleMember = (userId: string, checked: boolean) => {
    setSelectedUserIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(userId);
      else next.delete(userId);
      return next;
    });
  };

  return (
    <Page
      crumbs={[
        { label: "운영 · 관리", to: "/admin/governance" },
        { label: "그룹" },
      ]}
      description="부서 계층 없이 디스코드 역할처럼 팀원을 자유롭게 묶습니다. 인앱 접근 권한과 알림 수신 대상 지정에 사용합니다."
      create={
        <Button
          color="brand"
          variant="accent"
          size="s"
          className="den-header-mobile-circle"
          aria-label="새 그룹 만들기"
          title="새 그룹 만들기"
          start={<Icon name="plus" size={18} />}
          onClick={openCreate}
        >
          <span className="den-desktop-only">새 그룹 만들기</span>
        </Button>
      }
    >
      <TableControlBar
        searchValue={queryText}
        onSearchChange={setQueryText}
        searchPlaceholder="그룹 이름, 슬러그 검색..."
        searchLabel="그룹 검색"
        hasActiveFilters={Boolean(queryText.trim())}
        onResetFilters={() => setQueryText("")}
        countLabel={
          groupsQuery.isLoading ? undefined : `총 ${filteredGroups.length}개`
        }
      />

      {groupsQuery.isLoading ? (
        <div className="den-row" style={{ justifyContent: "center", padding: "48px 0" }}>
          <Spinner label="그룹 목록 불러오는 중" />
        </div>
      ) : (
        <div className="den-table-canvas">
          <Table size="m">
            <thead>
              <tr>
                <th scope="col">그룹</th>
                <th scope="col">슬러그</th>
                <th scope="col" data-align="end">
                  구성원
                </th>
                <th scope="col" data-align="end">
                  수정
                </th>
                <th scope="col" className="den-table-action-col" aria-label="작업" />
              </tr>
            </thead>
            <tbody>
              {filteredGroups.length === 0 ? (
                <tr className="den-table-empty-row">
                  <td colSpan={5} className="den-table-empty-cell">
                    <DenEmptyState
                      size="s"
                      kind={queryText.trim() ? "search" : "empty"}
                      title={
                        queryText.trim()
                          ? "조건에 맞는 그룹이 없습니다"
                          : "생성된 그룹이 없습니다"
                      }
                      description="예: dev, ops, finance 같은 그룹을 만들어 인앱 접근 권한과 알림 대상을 묶어 보세요."
                      actions={
                        <Button variant="accent" color="brand" size="s" onClick={openCreate}>
                          첫 그룹 만들기
                        </Button>
                      }
                    />
                  </td>
                </tr>
              ) : (
                filteredGroups.map((group) => (
                  <tr key={group.id} data-interactive="" onClick={() => openMembers(group)}>
                    <td>
                      <div className="den-table-entity">
                        <div
                          className="den-table-icon den-table-icon--compact"
                          data-tone="brand"
                          aria-hidden="true"
                        >
                          <Icon name="users" size={15} />
                        </div>
                        <div className="den-table-entity-text">
                          <div className="den-table-title">{group.name}</div>
                          <div className="den-table-sub">
                            {group.description || "설명 없음"}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <Badge variant="outlined" size="xs" className="den-mono">
                        @{group.slug}
                      </Badge>
                    </td>
                    <td data-align="end">
                      <span className="den-tabular">{group.memberCount}명</span>
                    </td>
                    <td data-align="end">
                      <span
                        className="den-table-meta-rest"
                        title={formatFullDateTime(group.updatedAt)}
                      >
                        {formatRelativeDate(group.updatedAt)}
                      </span>
                    </td>
                    <td
                      className="den-table-action-col"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="den-table-more-wrap">
                        <TableRowMenu
                          label={`${group.name} 작업 메뉴`}
                          items={[
                            {
                              id: "members",
                              label: "구성원 편집",
                              icon: "users",
                              onSelect: () => openMembers(group),
                            },
                            {
                              id: "edit",
                              label: "이름 · 설명 수정",
                              icon: "edit",
                              onSelect: () => openEdit(group),
                            },
                            {
                              id: "delete",
                              label: "그룹 삭제",
                              icon: "trash",
                              danger: true,
                              onSelect: () => setDeleteTarget(group),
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
      )}

      <ModalDialog
        id="den-group-editor"
        ref={editorDialogRef}
        size="s"
        label={editingGroup ? "그룹 수정" : "새 그룹 만들기"}
      >
        <form className="den-dialog-content" onSubmit={handleSave}>
          <div className="den-row-between">
            <h2 className="den-dialog-title">
              {editingGroup ? "그룹 수정" : "새 그룹 만들기"}
            </h2>
            <Button
              type="button"
              variant="plain"
              size="xs"
              aria-label="닫기"
              onClick={() => editorDialogRef.current?.close()}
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
            <Field
              label="그룹 슬러그"
              description="영문 소문자·숫자·하이픈 (예: dev, hr, ops)"
              required
            >
              <TextField
                variant="filled"
                placeholder="예: dev"
                value={slug}
                disabled={Boolean(editingGroup)}
                onChange={(e) => setSlug(e.target.value)}
                required
              />
            </Field>
            <Field label="표시 이름" required>
              <TextField
                variant="filled"
                placeholder="예: 개발팀"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </Field>
            <Field label="설명">
              <TextField
                variant="filled"
                placeholder="이 그룹이 접근할 인앱이나 알림 용도를 적어 두세요"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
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
                onClick={() => editorDialogRef.current?.close()}
              >
                취소
              </Button>
              <Button
                type="submit"
                color="brand"
                variant="accent"
                size="s"
                loading={saveMutation.isPending}
              >
                {editingGroup ? "저장" : "생성"}
              </Button>
            </div>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        id="den-group-members"
        ref={membersDialogRef}
        size="m"
        label="그룹 구성원 편집"
      >
        {memberTarget ? (
          <div className="den-dialog-content">
            <div className="den-row-between">
              <div className="den-row" style={{ gap: "8px" }}>
                <h2 className="den-dialog-title">{memberTarget.name} 구성원</h2>
                <Badge variant="outlined" size="xs" className="den-mono">
                  @{memberTarget.slug}
                </Badge>
              </div>
              <Button
                type="button"
                variant="plain"
                size="xs"
                aria-label="닫기"
                onClick={() => membersDialogRef.current?.close()}
              >
                <Icon name="close" size={16} />
              </Button>
            </div>

            <TextField
              variant="filled"
              size="s"
              placeholder="이름 또는 이메일 검색..."
              start={<Icon name="search" size={14} />}
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
            />

            <div className="den-member-picker-list">
              {filteredUsers.map((u) => {
                const checked = selectedUserIds.has(u.id);
                return (
                  <label key={u.id} className="den-member-picker-row">
                    <Checkbox
                      checked={checked}
                      onChange={(e) => toggleMember(u.id, e.target.checked)}
                    />
                    <Avatar
                      src={avatarPresetDataUri({ style: avatarStyle, seed: u.email })}
                      name={u.displayName}
                      size="s"
                      shape="rounded"
                    />
                    <div className="den-table-entity-text">
                      <div className="den-table-title">{u.displayName}</div>
                      <div className="den-table-sub">{u.email}</div>
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="den-linear-footer">
              <span className="den-muted" style={{ fontSize: "var(--hkui-sys-font-size-xs)" }}>
                {selectedUserIds.size}명 선택됨
              </span>
              <div className="den-row">
                <Button
                  type="button"
                  variant="plain"
                  size="s"
                  onClick={() => membersDialogRef.current?.close()}
                >
                  취소
                </Button>
                <Button
                  type="button"
                  color="brand"
                  variant="accent"
                  size="s"
                  loading={membersMutation.isPending}
                  onClick={() =>
                    membersMutation.mutate({
                      id: memberTarget.id,
                      userIds: Array.from(selectedUserIds),
                    })
                  }
                >
                  구성원 저장
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </ModalDialog>

      <ConfirmAlertDialog
        id="delete-group-dialog"
        open={Boolean(deleteTarget)}
        title={`'${deleteTarget?.name ?? ""}' 그룹을 삭제할까요?`}
        description="그룹에 연결된 구성원 매핑이 해제됩니다. 인앱 접근 정책은 필요 시 다시 설정하세요."
        confirmLabel="그룹 삭제"
        confirmColor="danger"
        loading={deleteMutation.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />
    </Page>
  );
}
