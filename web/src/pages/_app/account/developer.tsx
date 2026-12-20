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
  Spinner,
  Table,
  Tabs,
  TabsList,
  TabsTab,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { Icon } from "@/shared/ui/icon";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { ProblemDetailsError } from "@/shared/api/http";
import type { PatScope, PatView } from "@/shared/api/types";
import { formatFullDateTime, formatRelativeDate } from "@/shared/lib/format-date";
import { isAdminRole } from "@/shared/lib/permissions";
import { CodeSnippet } from "@/shared/ui/code-snippet";
import { ConfirmAlertDialog } from "@/shared/ui/confirm-alert-dialog";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Page } from "@/shared/ui/layout/page";
import { StatusDotBadge } from "@/shared/ui/status-badge";
import { TableRowMenu, type TableRowMenuItem } from "@/shared/ui/table-controls";

export const Route = createFileRoute("/_app/account/developer")({
  loader: ({ context }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.tokens,
        queryFn: () => denApi.tokens.list(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: denQueryKeys.projects,
        queryFn: () => denApi.projects.list(),
      }),
    ]),
  component: AccountDeveloperPage,
});

const MEMBER_SCOPES: Array<{ scope: PatScope; label: string }> = [
  { scope: "mcp:read", label: "mcp:read — MCP 기본 연결 (필수)" },
  { scope: "ontology:read", label: "ontology:read — 회사 지식 조회" },
  { scope: "ontology:propose", label: "ontology:propose — 회사 지식 등록 요청" },
  { scope: "catalog:read", label: "catalog:read — 마켓스토어·규칙 조회" },
  { scope: "projects:write", label: "projects:write — 에이전트 원클릭 프로젝트 온보딩 (권장)" },
];

const ADMIN_EXTRA_SCOPES: Array<{ scope: PatScope; label: string }> = [
  { scope: "ontology:write", label: "ontology:write — 회사 지식 수정 · 승인" },
  { scope: "catalog:write", label: "catalog:write — 마켓 등록 · 동기화" },
];

function AccountDeveloperPage() {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const isAdmin = isAdminRole(user.role);
  const queryClient = useQueryClient();
  const toast = useToast();
  const createDialogRef = useRef<HTMLDialogElement>(null);

  const [tab, setTab] = useState("quickstart");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [pendingRevokePat, setPendingRevokePat] = useState<PatView | null>(null);

  const [name, setName] = useState("");
  const [expiresInDays, setExpiresInDays] = useState("90");
  const [selectedScopes, setSelectedScopes] = useState<PatScope[]>([
    "mcp:read",
    "ontology:read",
    "ontology:propose",
    "catalog:read",
    "projects:write",
  ]);
  const [issuedRawToken, setIssuedRawToken] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const availableScopes = isAdmin ? [...MEMBER_SCOPES, ...ADMIN_EXTRA_SCOPES] : MEMBER_SCOPES;
  const mcpBaseUrl =
    typeof window !== "undefined" ? `${window.location.origin}/mcp` : "https://den.example.com/mcp";

  const globalMcpJson = JSON.stringify(
    {
      mcpServers: {
        den: {
          type: "http",
          url: mcpBaseUrl,
          headers: {
            Authorization: "Bearer ${DEN_PAT}",
          },
        },
      },
    },
    null,
    2,
  );

  const claudeCliCommand = `claude mcp add --transport http --scope user den ${mcpBaseUrl} --header "Authorization: Bearer \${DEN_PAT}"`;
  const envSetCommands = [
    "# Windows (PowerShell — 1회 실행 후 터미널/앱 재시작)",
    `setx DEN_PAT "${issuedRawToken ?? "den_pat_여기에_발급받은_토큰"}"`,
    "",
    "# macOS / Linux (~/.zshrc 또는 ~/.bashrc)",
    `export DEN_PAT="${issuedRawToken ?? "den_pat_여기에_발급받은_토큰"}"`,
  ].join("\n");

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
        title: "새 액세스 토큰을 발급했습니다.",
        description: "토큰 원문은 지금 화면에서만 1회 표시됩니다.",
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
  const activeTokenCount = tokens.filter((t) => !t.revokedAt).length;
  const projects = projectsQuery.data ?? [];

  return (
    <Page
      crumbs={[
        { label: "내 계정", to: "/account" },
        { label: "개발자 연동" },
      ]}
      description="내 코딩 에이전트(Claude Code · Codex · Antigravity · Cursor)에 Den MCP를 1회만 연결해 두면, 어느 프로젝트에서나 말 한 마디로 온보딩·규칙 검진을 실행할 수 있습니다."
      create={
        <Button
          color="brand"
          variant="accent"
          size="s"
          className="den-header-mobile-circle"
          aria-label="새 토큰 발급"
          title="새 토큰 발급"
          start={<Icon name="plus" size={18} />}
          onClick={() => createDialogRef.current?.showModal()}
        >
          <span className="den-desktop-only">새 토큰 발급</span>
        </Button>
      }
      views={
        <Tabs
          label="개발자 연동 보기"
          variant="plain"
          size="m"
          value={tab}
          onValueChange={setTab}
        >
          <TabsList>
            <TabsTab value="quickstart">빠른 시작 (1회 설정)</TabsTab>
            <TabsTab value="tokens">액세스 토큰 ({activeTokenCount})</TabsTab>
            <TabsTab value="snippets">프로젝트별 수동 설정</TabsTab>
          </TabsList>
        </Tabs>
      }
    >
      {issuedRawToken ? (
        <div className="den-stack-s" style={{ marginBottom: "var(--hkui-sys-space-m)" }}>
          <Callout color="warning" variant="filled-outlined">
            <p>
              이 토큰 원문은 보안을 위해 서버에 저장되지 않습니다. 지금 복사해{" "}
              <code className="den-mono">DEN_PAT</code> 환경변수에 보관하세요.
            </p>
          </Callout>
          <CodeSnippet title="발급된 액세스 토큰 (1회 표시)" code={issuedRawToken} />
        </div>
      ) : null}

      {tab === "quickstart" ? (
        <div className="den-stack-m">
          <Callout color="brand" size="s">
            <p>
              <strong>1회 설정만으로 모든 프로젝트를 온보딩할 수 있습니다.</strong> 회사 지식
              검색·변경 제안은 액세스 토큰만으로 전역 MCP에서 바로 사용할 수 있고, 프로젝트 동기화·배포
              문맥 도구는 등록된 프로젝트 마커(<code className="den-mono">.den-project.json</code>)가
              확인될 때만 열립니다.
            </p>
          </Callout>

          <Card
            variant="outlined"
            size="m"
            header={
              <div className="den-row-between">
                <div className="den-row" style={{ gap: "var(--hkui-sys-space-xs)" }}>
                  <Badge color="brand" variant="filled" size="s">
                    1단계
                  </Badge>
                  <strong>액세스 토큰 발급 및 환경변수 등록 (최초 1회)</strong>
                </div>
                {activeTokenCount > 0 ? (
                  <Badge color="success" variant="filled-outlined" size="xs">
                    활성 토큰 {activeTokenCount}개 보유 중
                  </Badge>
                ) : (
                  <Button
                    size="xs"
                    color="brand"
                    variant="accent"
                    start={<Icon name="plus" size={14} />}
                    onClick={() => createDialogRef.current?.showModal()}
                  >
                    토큰 발급하기
                  </Button>
                )}
              </div>
            }
          >
            <div className="den-stack-s">
              <p className="den-muted" style={{ margin: 0 }}>
                <code className="den-mono">projects:write</code> 스코프가 포함된 토큰을 1개 발급해
                내 PC 환경변수 <code className="den-mono">DEN_PAT</code>에 저장합니다.
              </p>
              <CodeSnippet title="DEN_PAT 환경변수 등록" code={envSetCommands} />
            </div>
          </Card>

          <Card
            variant="outlined"
            size="m"
            header={
              <div className="den-row" style={{ gap: "var(--hkui-sys-space-xs)" }}>
                <Badge color="brand" variant="filled" size="s">
                  2단계
                </Badge>
                <strong>내 코딩 에이전트에 전역 Den MCP 등록 (최초 1회)</strong>
              </div>
            }
          >
            <div className="den-stack-s">
              <p className="den-muted" style={{ margin: 0 }}>
                사용 중인 에이전트 도구에 아래 전역 MCP 주소를 한 번만 등록해 두면 프로젝트마다
                설정 파일을 직접 복사할 필요가 없습니다.
              </p>
              <div className="den-grid-two">
                <CodeSnippet
                  title="Claude Code (터미널 1줄 등록)"
                  description="사용자 전역 범위(--scope user)로 즉시 등록"
                  code={claudeCliCommand}
                />
                <CodeSnippet
                  title="Cursor · Antigravity · Codex · T3 Code (JSON)"
                  description="에이전트 MCP 설정에 추가"
                  code={globalMcpJson}
                />
              </div>
            </div>
          </Card>

          <Card
            variant="outlined"
            size="m"
            header={
              <div className="den-row" style={{ gap: "var(--hkui-sys-space-xs)" }}>
                <Badge color="success" variant="filled" size="s">
                  3단계
                </Badge>
                <strong>아무 프로젝트에서나 에이전트에게 한 마디로 온보딩</strong>
              </div>
            }
          >
            <div className="den-stack-s">
              <p className="den-muted" style={{ margin: 0 }}>
                새 프로젝트든 기존 프로젝트든 에이전트 채팅창에 아래처럼 말하면 프로젝트 자동
                등록, <code className="den-mono">.mcp.json</code> 생성, 스택 맞춤 가이드·스킬 추천과
                설치(<code className="den-mono">.agents/context.lock.json</code> ·{" "}
                <code className="den-mono">AGENTS.md</code>), 동기화 검증까지 자동으로 진행됩니다.
              </p>
              <div className="den-grid-two">
                <CodeSnippet
                  title="프로젝트 온보딩 (새/기존 저장소)"
                  description="또는 MCP 슬래시 프롬프트 den_onboard 사용"
                  code="이 프로젝트 Den으로 온보딩해 줘"
                />
                <CodeSnippet
                  title="규칙·스킬 버전 검진 및 업데이트"
                  description="또는 MCP 슬래시 프롬프트 den_doctor 사용"
                  code="이 프로젝트 Den 규칙 검진해 줘"
                />
              </div>
              <CodeSnippet
                title="로컬에서 개선한 스킬을 조직 표준으로 역기여"
                description="운영자 검토 큐(/admin/governance)에 Diff 제안 자동 제출"
                code="방금 고친 스킬을 Den 조직 표준으로 역기여 제안해 줘"
              />
            </div>
          </Card>
        </div>
      ) : tab === "tokens" ? (
        <div className="den-stack-m">
          {tokensQuery.isLoading ? (
            <Spinner label="토큰 목록 불러오는 중" />
          ) : tokens.length === 0 ? (
            <DenEmptyState
              stage
              kind="empty"
              title="발급된 액세스 토큰이 없습니다"
              description="로컬 코딩 에이전트에서 Den MCP를 사용하려면 먼저 액세스 토큰을 발급하세요."
              actions={
                <Button
                  color="brand"
                  variant="accent"
                  size="s"
                  start={<Icon name="plus" size={14} />}
                  onClick={() => createDialogRef.current?.showModal()}
                >
                  첫 토큰 발급
                </Button>
              }
            />
          ) : (
            <div className="den-table-canvas">
              <Table size="m">
                <thead>
                  <tr>
                    <th scope="col">토큰</th>
                    <th scope="col">상태</th>
                    <th scope="col">만료</th>
                    <th scope="col" data-align="end">
                      최근 사용
                    </th>
                    <th scope="col" className="den-table-action-col" aria-label="작업" />
                  </tr>
                </thead>
                <tbody>
                  {tokens.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <div className="den-table-entity">
                          <div
                            className="den-table-icon"
                            data-tone={t.revokedAt ? "danger" : "brand"}
                            aria-hidden="true"
                          >
                            <Icon name="lock" size={18} />
                          </div>
                          <div className="den-table-entity-text">
                            <div className="den-table-title">{t.name}</div>
                            <div className="den-table-sub">
                              <span className="den-table-sub-code">{t.tokenPrefix}…</span> ·{" "}
                              {t.scopes.join(", ")}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <StatusDotBadge color={t.revokedAt ? "danger" : "success"}>
                          {t.revokedAt ? "폐기됨" : "활성"}
                        </StatusDotBadge>
                      </td>
                      <td>
                        <span
                          className="den-table-cat"
                          title={t.expiresAt ? formatFullDateTime(t.expiresAt) : undefined}
                        >
                          {t.expiresAt ? formatRelativeDate(t.expiresAt) : "무기한"}
                        </span>
                      </td>
                      <td data-align="end">
                        <span
                          className="den-table-meta-rest"
                          title={t.lastUsedAt ? formatFullDateTime(t.lastUsedAt) : undefined}
                        >
                          {t.lastUsedAt ? formatRelativeDate(t.lastUsedAt) : "미사용"}
                        </span>
                      </td>
                      <td className="den-table-action-col">
                        <div className="den-table-more-wrap">
                          <TableRowMenu
                            label={`${t.name} 토큰 작업 메뉴`}
                            items={((): Array<TableRowMenuItem | "separator"> => {
                              const list: Array<TableRowMenuItem | "separator"> = [
                                {
                                  id: "copy-prefix",
                                  label: "접두사 복사",
                                  icon: "copy",
                                  onSelect: () => {
                                    void navigator.clipboard.writeText(t.tokenPrefix);
                                    toast.show({
                                      title: `'${t.tokenPrefix}' 복사됨`,
                                      color: "success",
                                    });
                                  },
                                },
                              ];
                              if (!t.revokedAt) {
                                list.push("separator", {
                                  id: "revoke",
                                  label: "토큰 폐기",
                                  icon: "trash",
                                  danger: true,
                                  disabled:
                                    revokeMutation.isPending && revokeMutation.variables === t.id,
                                  onSelect: () => setPendingRevokePat(t),
                                });
                              }
                              return list;
                            })()}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </div>
      ) : (
        <div className="den-stack-m">
          <Callout color="neutral" size="s">
            <p>
              전역 MCP를 쓰지 않고 특정 저장소에만 수동으로 연결하려는 경우, 아래에서 프로젝트를
              골라 <code className="den-mono">.mcp.json</code> 또는{" "}
              <code className="den-mono">.den-project.json</code>을 복사할 수 있습니다.
            </p>
          </Callout>

          {projectsQuery.isLoading ? (
            <Spinner label="프로젝트 목록 불러오는 중" />
          ) : projects.length === 0 ? (
            <DenEmptyState
              stage
              kind="empty"
              title="연결 가능한 프로젝트가 없습니다"
              description="빠른 시작 탭에서 전역 MCP를 연결하고 에이전트에게 'Den으로 온보딩해 줘'라고 요청하거나, 관리자에게 프로젝트 등록을 요청하세요."
            />
          ) : (
            <div className="den-table-canvas">
              <Table size="m">
                <thead>
                  <tr>
                    <th scope="col">프로젝트</th>
                    <th scope="col">연결 제품 지식</th>
                    <th scope="col">공개 범위</th>
                    <th scope="col" data-align="end">
                      연결 설정
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {projects.map((p) => {
                    const isSelected = selectedSlug === p.slug;
                    const visibilityLabel =
                      p.visibility === "public"
                        ? "외부 공개"
                        : p.visibility === "internal"
                          ? "내부 전용"
                          : "사내 전용";
                    return (
                      <tr
                        key={p.id}
                        data-interactive=""
                        data-selected={isSelected ? "" : undefined}
                        onClick={(e) => {
                          if ((e.target as HTMLElement).closest("a, button")) return;
                          setSelectedSlug(p.slug);
                        }}
                      >
                        <td>
                          <div className="den-table-entity">
                            <div
                              className="den-table-icon"
                              data-tone={isSelected ? "brand" : "neutral"}
                              aria-hidden="true"
                            >
                              <Icon name="folder" size={18} />
                            </div>
                            <div className="den-table-entity-text">
                              <div className="den-table-title">{p.name}</div>
                              <div className="den-table-sub">
                                <span className="den-table-sub-code">{p.slug}</span>
                                {p.repoSlug ? (
                                  <>
                                    {" · "}
                                    <span className="den-table-sub-code">{p.repoSlug}</span>
                                  </>
                                ) : null}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="den-table-sub-code">{p.ontologyProductKey ?? "-"}</span>
                        </td>
                        <td>
                          <span className="den-table-cat">{visibilityLabel}</span>
                        </td>
                        <td data-align="end">
                          <Button
                            size="xs"
                            variant={isSelected ? "accent" : "filled"}
                            color={isSelected ? "brand" : "neutral"}
                            onClick={() => setSelectedSlug(p.slug)}
                          >
                            설정 코드 보기
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </div>
          )}

          {selectedSlug && snippetsQuery.data ? (
            <div className="den-grid-two">
              <CodeSnippet
                title=".mcp.json (프로젝트별 설정)"
                description="프로젝트 루트에 배치하고 .gitignore에 추가하세요."
                code={JSON.stringify(snippetsQuery.data.mcpJson, null, 2)}
              />
              <CodeSnippet
                title=".den-project.json (2차 가드 마커 파일)"
                description="전역 MCP만 지원하는 도구용 프로젝트 식별 파일"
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
        label="새 액세스 토큰 발급"
      >
        <form className="den-dialog-content" onSubmit={handleSubmit}>
          <div className="den-row-between">
            <h2 className="den-dialog-title">새 액세스 토큰 발급</h2>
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
              <Field label="토큰 이름" required>
                <TextField
                  variant="filled"
                  placeholder="예: 내 노트북 코딩 에이전트"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </Field>
              <Field label="유효 기간 (일)" description="비워 두면 무기한">
                <TextField
                  variant="filled"
                  type="number"
                  min={1}
                  max={365}
                  value={expiresInDays}
                  onChange={(e) => setExpiresInDays(e.target.value)}
                />
              </Field>
            </div>
            <Field label="권한 범위" required>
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
                disabled={selectedScopes.length === 0}
              >
                토큰 발급
              </Button>
            </div>
          </div>
        </form>
      </ModalDialog>

      <ConfirmAlertDialog
        id="revoke-pat-dialog"
        open={pendingRevokePat !== null}
        title="액세스 토큰을 폐기할까요?"
        description={
          pendingRevokePat ? (
            <>
              <strong>{pendingRevokePat.name}</strong> (
              <code className="den-mono">{pendingRevokePat.tokenPrefix}…</code>) 토큰을 사용하는
              코딩 에이전트의 MCP 연결이 즉시 차단됩니다.
            </>
          ) : null
        }
        confirmLabel="토큰 폐기"
        loading={revokeMutation.isPending}
        onCancel={() => setPendingRevokePat(null)}
        onConfirm={() => {
          if (!pendingRevokePat) return;
          revokeMutation.mutate(pendingRevokePat.id, {
            onSettled: () => setPendingRevokePat(null),
          });
        }}
      />
    </Page>
  );
}
