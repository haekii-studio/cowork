import { useRef, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Card,
  Field,
  FieldGroup,
  ModalDialog,
  Select,
  Spinner,
  Table,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { CodeSnippet } from "@/shared/ui/code-snippet";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@haekii-studio/ui-react/icons";
import { Page } from "@/shared/ui/layout/page";
import { VisibilityBadge } from "@/shared/ui/status-badge";

export const Route = createFileRoute("/_app/admin/projects")({
  component: AdminProjectsPage,
});

function AdminProjectsPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const createDialogRef = useRef<HTMLDialogElement>(null);

  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [repoSlug, setRepoSlug] = useState("");
  const [productKey, setProductKey] = useState("");
  const [visibility, setVisibility] = useState<"public" | "private" | "internal">("private");
  const [formError, setFormError] = useState<string | null>(null);

  const projectsQuery = useQuery({
    queryKey: denQueryKeys.projects,
    queryFn: () => denApi.projects.list(),
  });

  const snippetsQuery = useQuery({
    queryKey: denQueryKeys.projectSnippets(selectedSlug ?? ""),
    queryFn: () => denApi.projects.snippets(selectedSlug!),
    enabled: selectedSlug !== null,
  });

  const createMutation = useMutation({
    mutationFn: denApi.projects.create,
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.projects });
      setSelectedSlug(created.slug);
      setSlug("");
      setName("");
      setRepoSlug("");
      setProductKey("");
      createDialogRef.current?.close();
      toast.show({
        title: `프로젝트 '${created.slug}'를 화이트리스트에 등록했습니다.`,
        color: "success",
      });
    },
    onError: (err) => {
      setFormError(err instanceof ProblemDetailsError ? err.message : "등록에 실패했습니다.");
    },
  });

  const rotateMutation = useMutation({
    mutationFn: denApi.projects.rotateMarker,
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.projects });
      void queryClient.invalidateQueries({
        queryKey: denQueryKeys.projectSnippets(updated.slug),
      });
      toast.show({
        title: `'${updated.slug}' 마커 토큰을 회전했습니다.`,
        description: "저장소 루트의 .den-project.json을 새 토큰으로 갱신하세요.",
        color: "warning",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: denApi.projects.remove,
    onSuccess: (_, deletedSlug) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.projects });
      if (selectedSlug === deletedSlug) {
        setSelectedSlug(null);
      }
      toast.show({ title: `프로젝트 '${deletedSlug}'를 비활성화했습니다.`, color: "neutral" });
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    createMutation.mutate({
      slug,
      name,
      repoSlug: repoSlug.trim() || null,
      ontologyProductKey: productKey.trim() || null,
      visibility,
    });
  };

  const projects = projectsQuery.data ?? [];

  return (
    <Page
      crumbs={[
        { label: "운영 · 관리", to: "/admin/governance" },
        { label: "프로젝트 화이트리스트" },
      ]}
      description="등록된 조직 프로젝트만 Remote MCP(/mcp) 연결을 허용해 개인·외부 저장소 오염을 방지합니다."
      create={
        <Button
          color="brand"
          variant="accent"
          size="s"
          start={<Icon name="plus" size={15} />}
          onClick={() => createDialogRef.current?.showModal()}
        >
          프로젝트 등록
        </Button>
      }
    >
      {projectsQuery.isLoading ? (
        <Spinner label="프로젝트 목록 불러오는 중" />
      ) : projects.length === 0 ? (
        <DenEmptyState
          kind="empty"
          title="등록된 프로젝트가 없습니다"
          description="Remote MCP에 연결할 조직 프로젝트를 먼저 화이트리스트에 등록하세요."
          actions={
            <Button
              color="brand"
              variant="accent"
              start={<Icon name="plus" size={15} />}
              onClick={() => createDialogRef.current?.showModal()}
            >
              첫 프로젝트 등록
            </Button>
          }
        />
      ) : (
        <Card variant="outlined" size="s">
          <Table size="m" striped>
            <thead>
              <tr>
                <th>슬러그</th>
                <th>이름 · 저장소</th>
                <th>제품 온톨로지</th>
                <th>공개 범위</th>
                <th>상태</th>
                <th>동작</th>
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id}>
                  <td className="den-mono" style={{ fontWeight: 600 }}>
                    {p.slug}
                  </td>
                  <td>
                    <div>{p.name}</div>
                    {p.repoSlug ? <div className="den-mono den-muted">{p.repoSlug}</div> : null}
                  </td>
                  <td className="den-mono">{p.ontologyProductKey ?? "-"}</td>
                  <td>
                    <VisibilityBadge visibility={p.visibility} />
                  </td>
                  <td>
                    <Badge color={p.isActive ? "success" : "neutral"} size="s">
                      {p.isActive ? "활성" : "비활성"}
                    </Badge>
                  </td>
                  <td>
                    <div className="den-row">
                      <Button
                        size="xs"
                        variant={selectedSlug === p.slug ? "accent" : "outlined"}
                        color={selectedSlug === p.slug ? "brand" : "neutral"}
                        onClick={() => setSelectedSlug(p.slug)}
                      >
                        MCP 스니펫
                      </Button>
                      <Button
                        size="xs"
                        variant="plain"
                        loading={rotateMutation.isPending && rotateMutation.variables === p.slug}
                        onClick={() => rotateMutation.mutate(p.slug)}
                      >
                        마커 회전
                      </Button>
                      <Button
                        size="xs"
                        color="danger"
                        variant="plain"
                        loading={deleteMutation.isPending && deleteMutation.variables === p.slug}
                        onClick={() => deleteMutation.mutate(p.slug)}
                      >
                        삭제
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      {selectedSlug && snippetsQuery.data ? (
        <div className="den-grid-two">
          <CodeSnippet
            title="1차 방어: .mcp.json (프로젝트 로컬 권장)"
            description="Claude Code · Cursor 등 프로젝트 로컬 MCP를 지원하는 도구용"
            code={JSON.stringify(snippetsQuery.data.mcpJson, null, 2)}
          />
          <CodeSnippet
            title="2차 방어: .den-project.json (저장소 루트 마커)"
            description="전역 MCP만 지원하는 클라이언트용 프로젝트 바인딩 마커"
            code={JSON.stringify(snippetsQuery.data.markerJson, null, 2)}
          />
        </div>
      ) : null}

      <ModalDialog
        id="create-project-dialog"
        ref={createDialogRef}
        size="m"
        label="프로젝트 화이트리스트 등록"
      >
        <form className="den-dialog-content" onSubmit={handleSubmit}>
          <h2 className="den-dialog-title">프로젝트 화이트리스트 등록</h2>
          {formError ? (
            <Callout color="danger" size="s">
              <p>{formError}</p>
            </Callout>
          ) : null}
          <FieldGroup>
            <Field label="프로젝트 슬러그" description="예: den, sample-app" required>
              <TextField value={slug} onChange={(e) => setSlug(e.target.value)} required />
            </Field>
            <Field label="프로젝트 이름" required>
              <TextField value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>
            <Field label="Git 저장소 (선택)" description="owner/repo 형식">
              <TextField
                placeholder="example-org/sample-app"
                value={repoSlug}
                onChange={(e) => setRepoSlug(e.target.value)}
              />
            </Field>
            <Field label="연결 레이어 1 제품 ID (선택)" description="예: product.sample-app">
              <TextField
                placeholder="product.sample-app"
                value={productKey}
                onChange={(e) => setProductKey(e.target.value)}
              />
            </Field>
            <Field label="공개 범위">
              <Select
                value={visibility}
                onChange={(e) =>
                  setVisibility(e.target.value as "public" | "private" | "internal")
                }
              >
                <option value="private">private</option>
                <option value="internal">internal</option>
                <option value="public">public</option>
              </Select>
            </Field>
          </FieldGroup>
          <div className="den-row" style={{ justifyContent: "flex-end" }}>
            <Button variant="outlined" onClick={() => createDialogRef.current?.close()}>
              취소
            </Button>
            <Button
              type="submit"
              color="brand"
              variant="accent"
              loading={createMutation.isPending}
            >
              등록
            </Button>
          </div>
        </form>
      </ModalDialog>
    </Page>
  );
}
