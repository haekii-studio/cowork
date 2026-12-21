import { useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Callout,
  Field,
  FieldGroup,
  Spinner,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { RoleEditorView } from "@/features/admin/admin-roles-panel";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Page } from "@/shared/ui/layout/page";
import { SettingsSection } from "@/shared/ui/layout/settings-page";

export const Route = createFileRoute("/_app/admin/roles/$roleId")({
  component: AdminRoleDetailPage,
});

function AdminRoleDetailPage() {
  const { roleId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);

  const rolesQuery = useQuery({
    queryKey: denQueryKeys.roles,
    queryFn: () => denApi.roles.list(),
    enabled: roleId !== "new",
  });

  const createMutation = useMutation({
    mutationFn: () => denApi.roles.create({ slug, name, description, permissions: [] }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.roles });
      toast.show({ title: `'${created.name}' 역할을 만들었습니다.`, color: "success" });
      void navigate({ to: "/admin/roles/$roleId", params: { roleId: created.id }, replace: true });
    },
    onError: (err) => {
      setError(err instanceof ProblemDetailsError ? err.message : "역할 생성에 실패했습니다.");
    },
  });

  if (roleId === "new") {
    return (
      <Page
        crumbs={[
          { label: "운영 · 관리", to: "/admin/git" },
          { label: "멤버 · 역할 · 팀", to: "/admin/users" },
          { label: "새 역할" },
        ]}
        maxWidth={720}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            setError(null);
            createMutation.mutate();
          }}
        >
          <SettingsSection title="새 역할 만들기" padded>
            {error ? (
              <Callout color="danger" size="s" role="alert">
                <p>{error}</p>
              </Callout>
            ) : null}
            <FieldGroup>
              <Field label="역할 슬러그" required>
                <TextField
                  variant="filled"
                  placeholder="예: app-reviewer"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  required
                />
              </Field>
              <Field label="역할 이름" required>
                <TextField
                  variant="filled"
                  placeholder="예: 앱 검토자"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </Field>
              <Field label="설명">
                <TextField
                  variant="filled"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </Field>
              <div className="coop-inline-actions">
                <Button
                  type="submit"
                  color="brand"
                  variant="accent"
                  size="s"
                  loading={createMutation.isPending}
                >
                  역할 만들기
                </Button>
              </div>
            </FieldGroup>
          </SettingsSection>
        </form>
      </Page>
    );
  }

  const role = (rolesQuery.data ?? []).find((r) => r.id === roleId);

  return (
    <Page
      crumbs={[
        { label: "운영 · 관리", to: "/admin/git" },
        { label: "멤버 · 역할 · 팀", to: "/admin/users" },
        { label: role?.name ?? "역할 편집" },
      ]}
      maxWidth={720}
    >
      {rolesQuery.isLoading ? (
        <Spinner label="역할 정보 불러오는 중" />
      ) : !role ? (
        <DenEmptyState kind="error" title="역할을 찾을 수 없습니다" />
      ) : (
        <RoleEditorView
          role={role}
          onDeleted={() => void navigate({ to: "/admin/users", search: { tab: "roles" } })}
        />
      )}
    </Page>
  );
}
