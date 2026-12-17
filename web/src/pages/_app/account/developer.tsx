import { useRef, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Callout,
  Card,
  Checkbox,
  Field,
  FieldGroup,
  ModalDialog,
  SegmentedControl,
  Spinner,
  Table,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { PatScope } from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import { CodeSnippet } from "@/shared/ui/code-snippet";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@haekii-studio/ui-react/icons";
import { Page } from "@/shared/ui/layout/page";
import { VisibilityBadge } from "@/shared/ui/status-badge";

export const Route = createFileRoute("/_app/account/developer")({
  component: AccountDeveloperPage,
});

const MEMBER_SCOPES: Array<{ scope: PatScope; label: string }> = [
  { scope: "mcp:read", label: "mcp:read (Remote MCP 연결 필수)" },
  { scope: "ontology:read", label: "ontology:read (레이어 1 조회)" },
  { scope: "ontology:propose", label: "ontology:propose (needs-review 초안 제안)" },
  { scope: "catalog:read", label: "catalog:read (레이어 2 마켓 조회)" },
];

const ADMIN_EXTRA_SCOPES: Array<{ scope: PatScope; label: string }> = [
  { scope: "ontology:write", label: "ontology:write (레이어 1 수정 · 승인)" },
  { scope: "catalog:write", label: "catalog:write (마켓 등록 · 동기화)" },
  { scope: "projects:write", label: "projects:write (프로젝트 화이트리스트 관리)" },
];

function AccountDeveloperPage() {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isAdmin = isAdminRole(user.role);
  const queryClient = useQueryClient();
  const toast = useToast();
  const createDialogRef = useRef<HTMLDialogElement>(null);

  const [tab, setTab] = useState("tokens");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [expiresInDays, setExpiresInDays] = useState("90");
  const [selectedScopes, setSelectedScopes] = useState<PatScope[]>([
    "mcp:read",
    "ontology:read",
    "ontology:propose",
    "catalog:read",
  ]);
  const [issuedRawToken, setIssuedRawToken] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const availableScopes = isAdmin ? [...MEMBER_SCOPES, ...ADMIN_EXTRA_SCOPES] : MEMBER_SCOPES;

  const tokensQuery = useQuery({
    queryKey: denQueryKeys.tokens,
    queryFn: () => denApi.tokens.list(),
  });

  const projectsQuery = useQuery({
    queryKey: denQueryKeys.projects,
    queryFn: () => denApi.projects.list(),
    enabled: tab === "snippets",
  });

  const snippetsQuery = useQuery({
    queryKey: denQueryKeys.projectSnippets(selectedSlug ?? ""),
    queryFn: () => denApi.projects.snippets(selectedSlug!),
    enabled: tab === "snippets" && selectedSlug !== null,
  });

  const createMutation = useMutation({
    mutationFn: denApi.tokens.create,
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.tokens });
      setIssuedRawToken(res.rawToken);
      setName("");
      createDialogRef.current?.close();
      toast.show({
        title: "새 PAT를 발급했습니다.",
        description: "원문 토큰은 지금 화면에서만 1회 표시됩니다.",
        color: "success",
      });
    },
    onError: (err) => {
      setFormError(err instanceof ProblemDetailsError ? err.message : "발급에 실패했습니다.");
    },
  });

  const revokeMutation = useMutation({
    mutationFn: denApi.tokens.revoke,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.tokens });
      toast.show({ title: "토큰을 폐기했습니다.", color: "neutral" });
    },
  });

  const toggleScope = (scope: PatScope) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const days = Number.parseInt(expiresInDays, 10);
    createMutation.mutate({
      name,
      scopes: selectedScopes,
      expiresInDays: Number.isFinite(days) && days > 0 ? days : null,
    });
  };

  const tokens = tokensQuery.data ?? [];
  const projects = projectsQuery.data ?? [];

  return (
    <Page
      crumbs={[
        { label: "내 계정", to: "/account" },
        { label: "개발자 연동" },
      ]}
      description="Claude Code · Codex · Cursor 등 로컬 개발자 에이전트에 연결할 개인 PAT와 프로젝트 MCP 스니펫을 관리합니다."
      create={
        tab === "tokens" ? (
          <Button
            color="brand"
            variant="accent"
            size="s"
            start={<Icon name="plus" size={16} />}
            onClick={() => createDialogRef.current?.showModal()}
          >
            새 PAT 발급
          </Button>
        ) : null
      }
      views={
        <SegmentedControl
          label="개발자 연동 보기"
          size="s"
          value={tab}
          onValueChange={setTab}
          options={[
            { value: "tokens", label: "내 PAT 토큰" },
            { value: "snippets", label: "프로젝트 MCP 스니펫" },
          ]}
        />
      }
    >
      {tab === "tokens" ? (
        <div className="den-stack-m">
          {issuedRawToken ? (
            <div className="den-stack-s">
              <Callout color="warning" variant="filled-outlined">
                <p>
                  이 토큰 원문은 보안을 위해 서버에 저장되지 않습니다. 지금 복사해{" "}
                  <code className="den-mono">DEN_PAT</code> 환경변수에 보관하세요.
                </p>
              </Callout>
              <CodeSnippet title="발급된 PAT (1회 표시)" code={issuedRawToken} />
            </div>
          ) : null}

          {tokensQuery.isLoading ? (
            <Spinner label="토큰 목록 불러오는 중" />
          ) : tokens.length === 0 ? (
            <DenEmptyState
              kind="empty"
              title="발급된 PAT가 없습니다"
              description="로컬 개발자 에이전트에서 Den Remote MCP를 쓰려면 개인 PAT를 발급하세요."
              actions={
                <Button
                  color="brand"
                  variant="accent"
                  start={<Icon name="plus" size={16} />}
                  onClick={() => createDialogRef.current?.showModal()}
                >
                  첫 PAT 발급
                </Button>
              }
            />
          ) : (
            <Card variant="outlined" size="s">
              <Table size="m" striped>
                <thead>
                  <tr>
                    <th>이름</th>
                    <th>접두사</th>
                    <th>스코프</th>
                    <th>만료 · 최근 사용</th>
                    <th>상태</th>
                    <th>동작</th>
                  </tr>
                </thead>
                <tbody>
                  {tokens.map((t) => (
                    <tr key={t.id}>
                      <td style={{ fontWeight: 600 }}>{t.name}</td>
                      <td className="den-mono">{t.tokenPrefix}…</td>
                      <td>
                        <div className="den-row" style={{ gap: "var(--hkui-sys-space-2xs)" }}>
                          {t.scopes.map((s) => (
                            <Badge key={s} variant="outlined" size="xs">
                              {s}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td className="den-muted">
                        <div>
                          만료:{" "}
                          {t.expiresAt
                            ? new Date(t.expiresAt).toLocaleDateString("ko-KR")
                            : "무기한"}
                        </div>
                        <div>
                          사용:{" "}
                          {t.lastUsedAt
                            ? new Date(t.lastUsedAt).toLocaleString("ko-KR")
                            : "미사용"}
                        </div>
                      </td>
                      <td>
                        <Badge color={t.revokedAt ? "danger" : "success"} size="s">
                          {t.revokedAt ? "폐기됨" : "활성"}
                        </Badge>
                      </td>
                      <td>
                        {!t.revokedAt ? (
                          <Button
                            size="xs"
                            color="danger"
                            variant="outlined"
                            loading={revokeMutation.isPending && revokeMutation.variables === t.id}
                            onClick={() => revokeMutation.mutate(t.id)}
                          >
                            폐기
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          )}
        </div>
      ) : (
        <div className="den-stack-m">
          <Callout color="brand" size="s">
            <p>
              작업 중인 사내 저장소 루트에 <code className="den-mono">.mcp.json</code>을 배치하면
              해당 프로젝트 문맥으로만 Den에 연결됩니다. 새 프로젝트 등록이나 마커 회전이 필요하면
              관리자에게 요청하세요.
            </p>
          </Callout>

          {projectsQuery.isLoading ? (
            <Spinner label="프로젝트 목록 불러오는 중" />
          ) : projects.length === 0 ? (
            <DenEmptyState
              kind="empty"
              title="연결 가능한 프로젝트가 없습니다"
              description="관리자가 프로젝트 화이트리스트에 프로젝트를 등록하면 여기에서 설정 스니펫을 복사할 수 있습니다."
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
                    <th>연결 설정</th>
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
                        {p.repoSlug ? (
                          <div className="den-mono den-muted">{p.repoSlug}</div>
                        ) : null}
                      </td>
                      <td className="den-mono">{p.ontologyProductKey ?? "-"}</td>
                      <td>
                        <VisibilityBadge visibility={p.visibility} />
                      </td>
                      <td>
                        <Button
                          size="xs"
                          variant={selectedSlug === p.slug ? "accent" : "outlined"}
                          color={selectedSlug === p.slug ? "brand" : "neutral"}
                          onClick={() => setSelectedSlug(p.slug)}
                        >
                          스니펫 보기
                        </Button>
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
        </div>
      )}

      <ModalDialog
        id="create-pat-dialog"
        ref={createDialogRef}
        size="m"
        label="새 PAT 발급"
      >
        <form className="den-dialog-content" onSubmit={handleSubmit}>
          <h2 className="den-dialog-title">새 Personal Access Token 발급</h2>
          {formError ? (
            <Callout color="danger" size="s">
              <p>{formError}</p>
            </Callout>
          ) : null}
          <FieldGroup>
            <Field label="토큰 이름" required>
              <TextField
                placeholder="예: MacBook Claude Code"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </Field>
            <Field label="유효 기간 (일)" description="비워 두면 무기한">
              <TextField
                type="number"
                min={1}
                max={365}
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(e.target.value)}
              />
            </Field>
            <Field label="허용 스코프" required>
              <div className="den-stack-xs">
                {availableScopes.map((item) => (
                  <label
                    key={item.scope}
                    className="den-row"
                    style={{ cursor: "pointer", alignItems: "center" }}
                  >
                    <Checkbox
                      checked={selectedScopes.includes(item.scope)}
                      onChange={() => toggleScope(item.scope)}
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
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
              disabled={selectedScopes.length === 0}
            >
              토큰 발급
            </Button>
          </div>
        </form>
      </ModalDialog>
    </Page>
  );
}
