import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Button, Select, Tabs, TabsList, TabsTab, useToast } from "@haekii-studio/ui-react";
import {
  BUILDER_DOC_SECTIONS,
  buildDocMarkdown,
  BuilderMobileHeader,
  getLocalAgentSnippets,
  type BuilderDocSectionId,
  type LocalAgentToolId,
} from "@/features/builder";
import { OAUTH_SCOPE_LIST } from "@/shared/lib/oauth-scopes";
import { Icon } from "@/shared/ui/icon";
import { useWorkspaceShell } from "@/shared/ui/layout/workspace-shell-context";

const VALID_SECTIONS = new Set<BuilderDocSectionId>([
  "getting-started",
  "local-agents",
  "build-plugin",
  "reference",
]);

function parseSection(value: unknown): BuilderDocSectionId {
  return typeof value === "string" && VALID_SECTIONS.has(value as BuilderDocSectionId)
    ? (value as BuilderDocSectionId)
    : "local-agents";
}

const AGENT_TABS: ReadonlyArray<{ id: LocalAgentToolId; label: string }> = [
  { id: "antigravity", label: "Antigravity" },
  { id: "claude", label: "Claude Code" },
  { id: "codex", label: "Codex" },
];

export const Route = createFileRoute("/_app/builder/docs/local-agents")({
  validateSearch: (search: Record<string, unknown>): { section?: BuilderDocSectionId } => ({
    section:
      typeof search.section === "string" && VALID_SECTIONS.has(search.section as BuilderDocSectionId)
        ? (search.section as BuilderDocSectionId)
        : undefined,
  }),
  component: BuilderDocsPage,
});

function BuilderDocsPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const toast = useToast();
  const { setTopbarMeta } = useWorkspaceShell();

  const activeSectionId = parseSection(search.section);
  const [agentTool, setAgentTool] = useState<LocalAgentToolId>("antigravity");

  const activeSection = useMemo(
    () => BUILDER_DOC_SECTIONS.find((s) => s.id === activeSectionId) ?? BUILDER_DOC_SECTIONS[1]!,
    [activeSectionId],
  );

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://cowork.example.com";
  const mcpUrl = `${origin.replace(/\/+$/, "")}/mcp`;
  const snippets = useMemo(() => getLocalAgentSnippets(origin), [origin]);

  useEffect(() => {
    setTopbarMeta({
      crumbs: [
        { label: "가이드", to: "/builder/docs/local-agents" },
        { label: activeSection.label },
      ],
    });
    return () => setTopbarMeta(null);
  }, [activeSection.label, setTopbarMeta]);

  const switchSection = (sectionId: BuilderDocSectionId) => {
    void navigate({
      to: "/builder/docs/local-agents",
      search: sectionId === "local-agents" ? {} : { section: sectionId },
      replace: true,
    });
  };

  const copyText = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.show({ title: message, color: "success" });
    } catch {
      toast.show({ title: "클립보드 복사에 실패했어요.", color: "warning" });
    }
  };

  const handleCopyPage = () => {
    const markdown = buildDocMarkdown(activeSectionId, origin);
    void copyText(markdown, "가이드 페이지를 마크다운으로 복사했어요.");
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-surface">
      <BuilderMobileHeader />

      {/* 모바일 전용 가이드 분야 선택 */}
      <div className="md:hidden px-4 py-2.5 border-b border-surface shrink-0 bg-surface">
        <Select
          variant="filled"
          size="m"
          aria-label="가이드 분야 선택"
          value={activeSectionId}
          onChange={(e) => switchSection(e.target.value as BuilderDocSectionId)}
        >
          {BUILDER_DOC_SECTIONS.map((section) => (
            <option key={section.id} value={section.id}>
              {section.label}
            </option>
          ))}
        </Select>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-[700px] mx-auto px-4 md:px-6 py-7 md:py-8 pb-24 md:pb-12 flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex flex-col gap-1.5 min-w-0">
              <div className="flex items-center gap-1.5 text-[12px] text-quiet">
                <span>{activeSection.label}</span>
                <span>/</span>
                <span className="text-normal">{activeSection.crumb}</span>
              </div>
              <h1 className="text-[22px] leading-[28px] font-semibold tracking-[-0.025em] text-normal m-0">
                {activeSection.title}
              </h1>
            </div>

            <Button
              variant="filled"
              size="s"
              start={<Icon name="copy" size={14} />}
              onClick={handleCopyPage}
              className="shrink-0 self-start"
            >
              페이지 복사
            </Button>
          </div>

          <p className="text-[13px] leading-[1.6] rounded-field bg-info-quiet px-4 py-3 text-info-on-quiet m-0">
            {activeSection.summary}
          </p>

          {activeSectionId === "local-agents" ? (
            <>
              <div className="rounded-box bg-surface-raised border border-surface overflow-hidden">
                <div className="flex items-center justify-between px-4 border-b border-surface bg-surface">
                  <div className="min-w-0">
                    <Tabs
                      value={agentTool}
                      onValueChange={(value) => setAgentTool(value as LocalAgentToolId)}
                      variant="plain"
                      size="s"
                      label="에이전트 도구 선택"
                    >
                      <TabsList className="gap-2">
                        {AGENT_TABS.map((tab) => (
                          <TabsTab key={tab.id} value={tab.id}>
                            {tab.label}
                          </TabsTab>
                        ))}
                      </TabsList>
                    </Tabs>
                  </div>

                  <Button
                    variant="plain"
                    size="xs"
                    start={<Icon name="copy" size={13} />}
                    onClick={() => void copyText(snippets[agentTool], "연결 설정을 복사했어요.")}
                    className="shrink-0 ml-3"
                  >
                    복사
                  </Button>
                </div>

                <pre className="px-4 py-4 font-mono text-[12.5px] leading-[1.65] text-normal overflow-x-auto m-0">
                  {snippets[agentTool]}
                </pre>
              </div>

              <section className="flex flex-col gap-3">
                <h2 className="text-[14px] font-semibold text-normal m-0">토큰 발급 안내</h2>
                <div className="rounded-field bg-surface-lowered/70 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-[12.5px] text-quiet m-0 leading-[1.55]">
                    위 설정의 <span className="font-mono text-normal">&lt;COWORK_TOKEN&gt;</span> 자리에는{" "}
                    <span className="font-mono text-normal">mcp:read</span> 권한이 포함된 개인 액세스 토큰을 넣어 주세요.
                  </p>
                  <Button
                    variant="outlined"
                    size="s"
                    render={<Link to="/account/developer" />}
                    className="shrink-0 self-start sm:self-center"
                  >
                    토큰 발급하러 가기
                  </Button>
                </div>
              </section>
            </>
          ) : null}

          {activeSectionId === "getting-started" ? (
            <section className="flex flex-col gap-4">
              <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface">
                <div className="py-3.5 flex flex-col gap-1">
                  <p className="text-[13.5px] font-semibold text-normal m-0">
                    1. 로컬 에이전트에 Cowork MCP 연결
                  </p>
                  <p className="text-[12.5px] text-quiet m-0 leading-[1.6]">
                    Antigravity, Claude Code, Codex에서 현재 워크스페이스 엔드포인트(
                    <span className="font-mono text-normal">{mcpUrl}</span>)를 등록하면 설치된 스킬과 도구를 바로 호출할 수 있어요.
                  </p>
                </div>
                <div className="py-3.5 flex flex-col gap-1">
                  <p className="text-[13.5px] font-semibold text-normal m-0">
                    2. 필요한 구성 요소로 플러그인 조합
                  </p>
                  <p className="text-[12.5px] text-quiet m-0 leading-[1.6]">
                    외부 웹 화면(앱), 원격 MCP 도구 서버, 마크다운 절차서(스킬)를 하나의 플러그인 단위로 묶어 관리합니다.
                  </p>
                </div>
                <div className="py-3.5 flex flex-col gap-1">
                  <p className="text-[13.5px] font-semibold text-normal m-0">
                    3. 디버거에서 즉시 점검
                  </p>
                  <p className="text-[12.5px] text-quiet m-0 leading-[1.6]">
                    에이전트에 연결하기 전에 연결 테스트 화면에서 입력 스키마와 응답 JSON, 쓰기 권한 가드를 미리 검증하세요.
                  </p>
                </div>
              </div>

              <div className="rounded-field bg-surface-lowered/70 px-4 py-3 flex items-center justify-between gap-3">
                <span className="font-mono text-[12.5px] text-normal truncate">{mcpUrl}</span>
                <Button
                  variant="plain"
                  size="xs"
                  start={<Icon name="copy" size={13} />}
                  onClick={() => void copyText(mcpUrl, "MCP 주소를 복사했어요.")}
                  className="shrink-0"
                >
                  주소 복사
                </Button>
              </div>
            </section>
          ) : null}

          {activeSectionId === "build-plugin" ? (
            <div className="flex flex-col gap-5">
              <section className="flex flex-col gap-2">
                <h2 className="text-[14px] font-semibold text-normal m-0">플러그인 유형 3가지</h2>
                <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface">
                  <div className="py-3.5">
                    <p className="text-[13.5px] font-semibold text-normal m-0">앱 · 화면</p>
                    <p className="text-[12.5px] text-quiet m-0 mt-1 leading-[1.55]">
                      외부 웹 제품을 사이드바에 노출하고 OAuth 2.0 PKCE SSO로 계정 연동을 제공합니다. 원격 MCP URL을 함께 지정해 도구도 노출할 수 있어요.
                    </p>
                  </div>
                  <div className="py-3.5">
                    <p className="text-[13.5px] font-semibold text-normal m-0">MCP 커넥터</p>
                    <p className="text-[12.5px] text-quiet m-0 mt-1 leading-[1.55]">
                      Streamable HTTP 또는 SSE 엔드포인트를 등록해 워크스페이스 에이전트와 로컬 에이전트가 외부 도구를 안전하게 호출하도록 연결합니다.
                    </p>
                  </div>
                  <div className="py-3.5">
                    <p className="text-[13.5px] font-semibold text-normal m-0">스킬 · 지침</p>
                    <p className="text-[12.5px] text-quiet m-0 mt-1 leading-[1.55]">
                      반복 업무 절차와 팀 규칙을 마크다운 문서(<span className="font-mono text-normal">SKILL.md</span>)로 저장해 에이전트 문맥에 포함합니다.
                    </p>
                  </div>
                </div>
              </section>

              <section className="flex flex-col gap-2">
                <h2 className="text-[14px] font-semibold text-normal m-0">에이전트 권한 모드</h2>
                <dl className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface m-0">
                  <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[13px]">
                    <dt className="font-mono text-normal">read_only</dt>
                    <dd className="m-0 text-quiet">읽기 전용 도구만 허용하고 쓰기 호출을 차단합니다.</dd>
                  </div>
                  <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[13px]">
                    <dt className="font-mono text-normal">ask_write</dt>
                    <dd className="m-0 text-quiet">쓰기 도구는 대화방 승인 카드를 거쳐 실행합니다(권장).</dd>
                  </div>
                  <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[13px]">
                    <dt className="font-mono text-normal">auto_allow</dt>
                    <dd className="m-0 text-quiet">연결된 에이전트가 도구를 즉시 실행하도록 허용합니다.</dd>
                  </div>
                </dl>
              </section>
            </div>
          ) : null}

          {activeSectionId === "reference" ? (
            <div className="flex flex-col gap-5">
              <section className="flex flex-col gap-2">
                <h2 className="text-[14px] font-semibold text-normal m-0">엔드포인트 규격</h2>
                <dl className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface m-0 text-[12.5px]">
                  <div className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <dt className="font-mono text-normal">{mcpUrl}</dt>
                    <dd className="m-0 text-quiet">Remote MCP (Streamable HTTP · Bearer PAT)</dd>
                  </div>
                  <div className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <dt className="font-mono text-normal">GET /api/v1/builder/plugins/:slug/tools</dt>
                    <dd className="m-0 text-quiet">도구 목록 · 입력 스키마 · 기본 파라미터 조회</dd>
                  </div>
                  <div className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <dt className="font-mono text-normal">POST /api/v1/builder/plugins/:slug/test</dt>
                    <dd className="m-0 text-quiet">도구 테스트 실행 (내장 기본 도구 슬러그: _cowork)</dd>
                  </div>
                </dl>
              </section>

              <section className="flex flex-col gap-2">
                <h2 className="text-[14px] font-semibold text-normal m-0">OAuth 2.0 스코프</h2>
                <dl className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface m-0 text-[12.5px]">
                  {OAUTH_SCOPE_LIST.map((scope) => (
                    <div
                      key={scope.scope}
                      className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                    >
                      <dt className="font-mono text-normal">{scope.scope}</dt>
                      <dd className="m-0 text-quiet">{scope.label}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            </div>
          ) : null}

          {/* 다음 단계 */}
          <section className="flex flex-col gap-2 pt-2">
            <h2 className="text-[15px] font-semibold text-normal m-0">다음 단계</h2>
            <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70">
              <Link
                to="/builder/tester"
                className="py-3 flex items-center justify-between gap-3 group"
              >
                <span className="text-[13px] font-medium text-normal group-hover:underline">
                  연결 테스트에서 응답 확인하기
                </span>
                <Icon name="chevron-right" size={16} className="text-quiet shrink-0" />
              </Link>
              <Link
                to="/builder/plugins"
                className="py-3 flex items-center justify-between gap-3 group"
              >
                <span className="text-[13px] font-medium text-normal group-hover:underline">
                  내 플러그인에 도구·스킬 조합하기
                </span>
                <Icon name="chevron-right" size={16} className="text-quiet shrink-0" />
              </Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
