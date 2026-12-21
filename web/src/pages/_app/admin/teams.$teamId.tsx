import { useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Callout,
  Field,
  FieldGroup,
  Select,
  Spinner,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { TeamEditorView } from "@/features/admin/admin-teams-panel";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Page } from "@/shared/ui/layout/page";
import { SettingsSection } from "@/shared/ui/layout/settings-page";

export const Route = createFileRoute("/_app/admin/teams/$teamId")({
  component: AdminTeamDetailPage,
});

function AdminTeamDetailPage() {
  const { teamId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [parentId, setParentId] = useState("");
  const [leadUserId, setLeadUserId] = useState("");
  const [error, setError] = useState<string | null>(null);

  const teamsQuery = useQuery({
    queryKey: denQueryKeys.teams,
    queryFn: () => denApi.teams.list(),
  });
  const usersQuery = useQuery({
    queryKey: denQueryKeys.users,
    queryFn: () => denApi.auth.listUsers(),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      denApi.teams.create({
        slug,
        name,
        description,
        parentId: parentId || null,
        leadUserId: leadUserId || null,
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.teams });
      toast.show({ title: `'${created.name}' 팀을 만들었습니다.`, color: "success" });
      void navigate({ to: "/admin/teams/$teamId", params: { teamId: created.id }, replace: true });
    },
    onError: (err) => {
      setError(err instanceof ProblemDetailsError ? err.message : "팀 생성에 실패했습니다.");
    },
  });

  const teams = teamsQuery.data?.items ?? [];
  const users = usersQuery.data ?? [];

  if (teamId === "new") {
    return (
      <Page
        crumbs={[
          { label: "운영 · 관리", to: "/admin/git" },
          { label: "멤버 · 역할 · 팀", to: "/admin/users" },
          { label: "새 팀" },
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
          <SettingsSection title="새 팀 만들기" padded>
            {error ? (
              <Callout color="danger" size="s" role="alert">
                <p>{error}</p>
              </Callout>
            ) : null}
            <FieldGroup>
              <Field label="팀 이름" required>
                <TextField
                  variant="filled"
                  placeholder="예: 개발팀"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </Field>
              <Field label="슬러그" required>
                <TextField
                  variant="filled"
                  placeholder="예: engineering"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  required
                />
              </Field>
              <Field label="상위 팀 (선택)">
                <Select
                  variant="filled"
                  value={parentId}
                  onChange={(e) => setParentId(e.target.value)}
                >
                  <option value="">없음 (최상위 팀)</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {"\u00A0".repeat(t.depth * 3)}
                      {t.depth > 0 ? "└ " : ""}
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="팀 리더 (선택)">
                <Select
                  variant="filled"
                  value={leadUserId}
                  onChange={(e) => setLeadUserId(e.target.value)}
                >
                  <option value="">지정 안 함</option>
                  {users
                    .filter((u) => u.isActive)
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.displayName} ({u.email})
                      </option>
                    ))}
                </Select>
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
                  팀 만들기
                </Button>
              </div>
            </FieldGroup>
          </SettingsSection>
        </form>
      </Page>
    );
  }

  const team = teams.find((t) => t.id === teamId);

  return (
    <Page
      crumbs={[
        { label: "운영 · 관리", to: "/admin/git" },
        { label: "멤버 · 역할 · 팀", to: "/admin/users" },
        { label: team?.name ?? "팀 편집" },
      ]}
      maxWidth={720}
    >
      {teamsQuery.isLoading ? (
        <Spinner label="팀 정보 불러오는 중" />
      ) : !team ? (
        <DenEmptyState kind="error" title="팀을 찾을 수 없습니다" />
      ) : (
        <TeamEditorView
          team={team}
          allTeams={teams}
          users={users}
          onDeleted={() => void navigate({ to: "/admin/users", search: { tab: "teams" } })}
        />
      )}
    </Page>
  );
}
