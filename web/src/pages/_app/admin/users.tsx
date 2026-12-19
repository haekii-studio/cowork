import { useRef, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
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
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { UserRole } from "@/shared/api/types";
import { getRoleLabel, isAdminRole } from "@/shared/lib/permissions";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";

export const Route = createFileRoute("/_app/admin/users")({
  component: AdminUsersPage,
});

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
          start={<Icon name="plus" size={15} />}
          onClick={() => createDialogRef.current?.showModal()}
        >
          팀원 계정 생성
        </Button>
      }
    >
      {usersQuery.isLoading ? (
        <Spinner label="사용자 목록 불러오는 중" />
      ) : users.length === 0 ? (
        <DenEmptyState kind="empty" title="등록된 사용자가 없습니다" />
      ) : (
        <div className="den-table-frame">
          <Table size="m" striped>
            <thead>
              <tr>
                <th scope="col">표시 이름</th>
                <th scope="col">이메일</th>
                <th scope="col">역할</th>
                <th scope="col">상태</th>
                <th scope="col" data-align="end">
                  생성 시각
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div className="den-row">
                      <Avatar
                        src={avatarPresetDataUri({ style: avatarStyle, seed: u.email })}
                        name={u.displayName}
                        size="xs"
                        color={isAdminRole(u.role) ? "brand" : "neutral"}
                      />
                      <span style={{ fontWeight: 600 }}>{u.displayName}</span>
                    </div>
                  </td>
                  <td className="den-mono">{u.email}</td>
                  <td>
                    <Badge color={isAdminRole(u.role) ? "brand" : "neutral"} size="s">
                      {getRoleLabel(u.role)}
                    </Badge>
                  </td>
                  <td>
                    <Badge color={u.isActive ? "success" : "neutral"} size="s">
                      {u.isActive ? "활성" : "비활성"}
                    </Badge>
                  </td>
                  <td className="den-muted" data-align="end">
                    {new Date(u.createdAt).toLocaleString("ko-KR")}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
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
