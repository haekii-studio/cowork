import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Button, Select, useToast } from "@haekii-studio/ui-react";
import {
  BUILDER_DOC_SECTIONS,
  buildDocMarkdown,
  BuilderMobileHeader,
  LocalAgentOnboardingGuide,
  type BuilderDocSectionId,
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
  const [serverAlias, setServerAlias] = useState("cowork");

  const activeSection = useMemo(
    () => BUILDER_DOC_SECTIONS.find((s) => s.id === activeSectionId) ?? BUILDER_DOC_SECTIONS[1]!,
    [activeSectionId],
  );

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://cowork.example.com";
  const mcpUrl = `${origin.replace(/\/+$/, "")}/mcp`;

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
    const markdown = buildDocMarkdown(activeSectionId, origin, serverAlias);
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
            <LocalAgentOnboardingGuide
              origin={origin}
              serverAlias={serverAlias}
              onServerAliasChange={setServerAlias}
            />
          ) : null}

          {activeSectionId === "getting-started" ? (
            <section className="flex flex-col gap-4">
              <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface">
                <div className="py-3.5 flex flex-col gap-1">
                  <p className="text-[13.5px] font-semibold text-normal m-0">
                    1. 0단계 시각 가이드 · 빌더 도우미 DM으로 연결
                  </p>
                  <p className="text-[12.5px] text-quiet m-0 leading-[1.6]">
                    복사형 온보딩 프롬프트로 현재 워크스페이스 주소(
                    <span className="font-mono text-normal">{mcpUrl}</span>)를 프로젝트 폴더에 격리 연결하고, 막히면 빌더 도우미에게 바로 물어보세요.
                  </p>
                </div>
                <div className="py-3.5 flex flex-col gap-1">
                  <p className="text-[13.5px] font-semibold text-normal m-0">
                    2. 로컬·Git 원본에서 스냅샷 publish
                  </p>
                  <p className="text-[12.5px] text-quiet m-0 leading-[1.6]">
                    가이드와 스킬 모두 로컬·Git 원본에서 작성·리뷰한 뒤 로컬 에이전트(MCP)나 CI(CLI)로 Cowork 스냅샷 허브에 publish해요.
                  </p>
                </div>
                <div className="py-3.5 flex flex-col gap-1">
                  <p className="text-[13.5px] font-semibold text-normal m-0">
                    3. 웹에서 버전 확인 · 연결 테스트 · 권한 관리
                  </p>
                  <p className="text-[12.5px] text-quiet m-0 leading-[1.6]">
                    발행된 버전과 내용을 확인하고 연결 테스트 화면에서 입력 스키마와 쓰기 권한 가드를 바로 검증해요.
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
                <h2 className="text-[14px] font-semibold text-normal m-0">
                  가이드 · 스킬 단일 배포 원칙
                </h2>
                <div className="rounded-field bg-surface-lowered/70 px-4 py-3.5 text-[12.5px] text-quiet leading-[1.6]">
                  Cowork 코어는 외부 Git 저장소에 직접 연결되지 않아요. 수정 원본은 로컬과 Git에 두고,{" "}
                  <span className="text-normal font-medium">로컬 에이전트(MCP) 또는 CI(CLI)</span>로 버전 스냅샷을{" "}
                  <span className="font-mono text-normal">publish</span>해 주세요. 웹 화면은 버전·내용 확인, 연결 테스트, 권한·에이전트 연결과 가벼운 예외 수정에 사용해요.
                </div>
              </section>

              <section className="flex flex-col gap-2">
                <h2 className="text-[14px] font-semibold text-normal m-0">플러그인 유형 3가지</h2>
                <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface">
                  <div className="py-3.5">
                    <p className="text-[13.5px] font-semibold text-normal m-0">앱 · 화면</p>
                    <p className="text-[12.5px] text-quiet m-0 mt-1 leading-[1.55]">
                      외부 웹 제품을 사이드바에 노출하고 OAuth 2.0 PKCE SSO로 계정 연동을 제공해요. 원격 MCP URL을 함께 지정해 도구도 연결할 수 있어요.
                    </p>
                  </div>
                  <div className="py-3.5">
                    <p className="text-[13.5px] font-semibold text-normal m-0">MCP 커넥터</p>
                    <p className="text-[12.5px] text-quiet m-0 mt-1 leading-[1.55]">
                      Streamable HTTP 또는 SSE 엔드포인트를 등록해 워크스페이스 에이전트와 로컬 에이전트가 외부 도구를 안전하게 호출하도록 연결해요.
                    </p>
                  </div>
                  <div className="py-3.5">
                    <p className="text-[13.5px] font-semibold text-normal m-0">스킬 · 지침</p>
                    <p className="text-[12.5px] text-quiet m-0 mt-1 leading-[1.55]">
                      반복 업무 절차(<span className="font-mono text-normal">SKILL.md</span> ·{" "}
                      <span className="font-mono text-normal">references/*</span>)와 팀 가이드를 스냅샷(버전 + CAS)으로 발행해 배포해요.
                    </p>
                  </div>
                </div>
              </section>

              <section className="flex flex-col gap-2">
                <h2 className="text-[14px] font-semibold text-normal m-0">에이전트 권한 모드</h2>
                <dl className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface m-0">
                  <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[13px]">
                    <dt className="font-mono text-normal">read_only</dt>
                    <dd className="m-0 text-quiet">읽기 전용 도구만 허용하고 쓰기 호출을 차단해요.</dd>
                  </div>
                  <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[13px]">
                    <dt className="font-mono text-normal">ask_write</dt>
                    <dd className="m-0 text-quiet">쓰기 도구는 대화방 승인 카드를 거쳐 실행해요(권장).</dd>
                  </div>
                  <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[13px]">
                    <dt className="font-mono text-normal">auto_allow</dt>
                    <dd className="m-0 text-quiet">연결된 에이전트가 도구를 즉시 실행하도록 허용해요.</dd>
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
                    <dt className="font-mono text-normal">
                      POST /api/v1/catalog/items/:itemType/:slug/revisions
                    </dt>
                    <dd className="m-0 text-quiet">가이드·스킬·플러그인 스냅샷 publish (CAS 보관)</dd>
                  </div>
                  <div className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <dt className="font-mono text-normal">GET /api/v1/catalog/official/status</dt>
                    <dd className="m-0 text-quiet">공식 카탈로그 URL 구독 상태 조회 (토큰 없음)</dd>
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
                <h2 className="text-[14px] font-semibold text-normal m-0">공식 카탈로그 구독 설정</h2>
                <div className="rounded-field bg-surface-lowered/70 px-4 py-3 text-[12.5px] text-quiet leading-[1.6]">
                  환경 변수 <span className="font-mono text-normal">COWORK_OFFICIAL_CATALOG_URL</span>에 공식 카탈로그 주소 1곳을 지정하면 별도 토큰 없이 구독해요. 비워 두거나 일시적으로 연결할 수 없어도 서버 부팅에는 영향이 없어요.
                </div>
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
                  내 플러그인 버전·권한 관리하기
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
