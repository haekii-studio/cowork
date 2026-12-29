import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Badge,
  Button,
  Field,
  Tabs,
  TabsList,
  TabsTab,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/shared/model/branding-sync";
import { Icon } from "@/shared/ui/icon";
import {
  buildOnboardingPrompt,
  buildTeamInviteGuide,
  getLocalAgentPatSnippets,
  getPluginInstallSnippets,
  normalizeServerAlias,
  type LocalAgentToolId,
} from "./docs-content";

export interface LocalAgentOnboardingGuideProps {
  origin: string;
  serverAlias: string;
  onServerAliasChange: (next: string) => void;
}

const AGENT_TABS: ReadonlyArray<{ id: LocalAgentToolId; label: string }> = [
  { id: "claude", label: "Claude Code" },
  { id: "codex", label: "Codex" },
  { id: "antigravity", label: "Antigravity" },
];

const WORKSPACE_ISOLATION_EXAMPLES: ReadonlyArray<{
  folder: string;
  alias: string;
  scope: string;
  badge: string;
}> = [
  {
    folder: "company-a/",
    alias: "cowork-acme",
    scope: "회사 A 워크스페이스 전용",
    badge: "격리됨",
  },
  {
    folder: "company-b/",
    alias: "cowork-studio",
    scope: "회사 B 워크스페이스 전용",
    badge: "격리됨",
  },
  {
    folder: "personal-app/",
    alias: "cowork-personal",
    scope: "개인 프로젝트 전용",
    badge: "격리됨",
  },
];

const STEP_NAV: ReadonlyArray<{
  num: string;
  id: string;
  label: string;
}> = [
  { num: "1", id: "step-prepare", label: "연결 준비" },
  { num: "2", id: "step-connect", label: "로컬 에이전트 연결" },
  { num: "3", id: "step-isolate", label: "폴더 단위 격리" },
  { num: "4", id: "step-verify", label: "연결 확인 · 배포" },
];

/**
 * 디스코드식 4단계 시각 가이드로 빌더 0단계 로컬 에이전트 OAuth 2.1 연결, 멀티 워크스페이스 격리,
 * 가이드·스킬 단일 스냅샷 publish 흐름을 안내합니다.
 */
export function LocalAgentOnboardingGuide({
  origin,
  serverAlias,
  onServerAliasChange,
}: LocalAgentOnboardingGuideProps) {
  const toast = useToast();
  const branding = useWorkspaceBranding();
  const [agentTool, setAgentTool] = useState<LocalAgentToolId>("claude");
  const [showManualConfig, setShowManualConfig] = useState(false);
  const [showPatFallback, setShowPatFallback] = useState(false);

  const cleanOrigin = origin.replace(/\/+$/, "");
  const mcpUrl = `${cleanOrigin}/mcp`;
  const effectiveAlias = normalizeServerAlias(serverAlias);
  const pluginInstallSnippets = useMemo(
    () => getPluginInstallSnippets(cleanOrigin, effectiveAlias),
    [cleanOrigin, effectiveAlias],
  );
  const patSnippets = useMemo(
    () => getLocalAgentPatSnippets(cleanOrigin, effectiveAlias),
    [cleanOrigin, effectiveAlias],
  );
  const onboardingPrompt = useMemo(
    () => buildOnboardingPrompt({ origin: cleanOrigin, serverAlias: effectiveAlias }),
    [cleanOrigin, effectiveAlias],
  );
  const teamInviteGuide = useMemo(
    () =>
      buildTeamInviteGuide({
        origin: cleanOrigin,
        workspaceName: branding.name,
        serverAlias: effectiveAlias,
      }),
    [cleanOrigin, branding.name, effectiveAlias],
  );
  const publishSample = `POST ${cleanOrigin}/api/v1/catalog/items/skill/<slug>/revisions`;

  const copyText = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.show({ title: message, color: "success" });
    } catch {
      toast.show({ title: "클립보드 복사에 실패했어요.", color: "warning" });
    }
  };

  return (
    <div className="flex flex-col gap-8">
      {/* 단계 빠른 이동 스트립 */}
      <nav
        aria-label="온보딩 4단계 목차"
        className="grid grid-cols-2 sm:grid-cols-4 gap-2"
      >
        {STEP_NAV.map((step) => (
          <a
            key={step.id}
            href={`#${step.id}`}
            className="rounded-field bg-surface-lowered px-3 py-2.5 flex items-center gap-2.5 hover:bg-neutral-quiet transition-colors min-w-0"
          >
            <span className="w-5 h-5 rounded-full bg-surface text-normal text-[11.5px] font-semibold flex items-center justify-center shrink-0 tabular-nums border border-surface">
              {step.num}
            </span>
            <span className="text-[12.5px] font-medium text-normal truncate">
              {step.label}
            </span>
          </a>
        ))}
      </nav>

      {/* 1단계: 연결 준비 (OAuth 2.1 원클릭 브라우저 로그인) */}
      <section id="step-prepare" className="flex flex-col gap-4 scroll-mt-6">
        <div className="flex items-start gap-3">
          <span className="w-7 h-7 rounded-full bg-brand-loud text-brand-on-loud text-[13px] font-semibold flex items-center justify-center shrink-0 tabular-nums mt-0.5">
            1
          </span>
          <div className="flex flex-col gap-1 min-w-0">
            <h2 className="text-[17px] leading-6 font-semibold tracking-[-0.02em] text-normal m-0">
              연결 준비하기
            </h2>
            <p className="text-[13px] text-quiet m-0 leading-[1.6]">
              토큰을 발급하거나 환경 변수를 만질 필요가 없어요. 주소만 등록하면 첫 연결 때 브라우저 로그인으로 바로 인증돼요.
            </p>
          </div>
        </div>

        {/* 시각 가이드 카드: 현재 워크스페이스 주소 + OAuth 2.1 3단계 흐름 */}
        <div className="rounded-box bg-surface-raised border border-surface overflow-hidden">
          <div className="px-4 py-2.5 bg-surface-lowered border-b border-surface flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Icon name="shield" variant="duotone" size={15} className="text-normal shrink-0" />
              <span className="text-[12px] font-medium text-normal truncate">
                원클릭 브라우저 로그인 (OAuth 2.1 · 권장)
              </span>
            </div>
            <Badge size="xs" color="success" variant="filled">
              토큰 불필요
            </Badge>
          </div>

          <div className="p-4 flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-field bg-surface border border-surface px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-[11.5px] text-quiet m-0">현재 워크스페이스 Remote MCP 주소</p>
                <p className="font-mono text-[12.5px] text-normal m-0 mt-0.5 truncate">{mcpUrl}</p>
              </div>
              <Button
                variant="plain"
                size="xs"
                start={<Icon name="copy" size={13} />}
                onClick={() => void copyText(mcpUrl, "MCP 주소를 복사했어요.")}
                className="shrink-0 self-start sm:self-center"
              >
                주소 복사
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="rounded-field bg-surface-lowered/80 px-3.5 py-3 flex items-start gap-2.5">
                <Icon name="plug" variant="duotone" size={16} className="text-normal shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[12px] font-semibold text-normal m-0">1. 주소 등록</p>
                  <p className="text-[12px] text-quiet m-0 mt-0.5 leading-[1.5]">
                    헤더나 비밀키 없이 URL만 프로젝트에 추가해요.
                  </p>
                </div>
              </div>
              <div className="rounded-field bg-surface-lowered/80 px-3.5 py-3 flex items-start gap-2.5">
                <Icon name="globe" variant="duotone" size={16} className="text-normal shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[12px] font-semibold text-normal m-0">2. 브라우저 로그인</p>
                  <p className="text-[12px] text-quiet m-0 mt-0.5 leading-[1.5]">
                    첫 호출 시 열리는 동의 화면에서 한 번만 승인해요.
                  </p>
                </div>
              </div>
              <div className="rounded-field bg-surface-lowered/80 px-3.5 py-3 flex items-start gap-2.5">
                <Icon name="check-circle" variant="duotone" size={16} className="text-normal shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[12px] font-semibold text-normal m-0">3. 바로 사용</p>
                  <p className="text-[12px] text-quiet m-0 mt-0.5 leading-[1.5]">
                    내 권한 범위 안에서 지식베이스와 스킬을 바로 써요.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
              <p className="text-[12px] text-quiet m-0">
                새 팀원에게는 첫 3분 안내문을 메신저로 바로 전달하세요. 자동화 환경만 토큰(PAT)을 발급해요.
              </p>
              <div className="flex items-center gap-1.5 shrink-0 self-start sm:self-center">
                <Button
                  variant="outlined"
                  size="xs"
                  start={<Icon name="copy" size={12} />}
                  onClick={() =>
                    void copyText(teamInviteGuide, "팀원 초대 첫 3분 안내문을 복사했어요.")
                  }
                >
                  팀원 안내문 복사
                </Button>
                <Button
                  variant="plain"
                  size="xs"
                  render={<Link to="/account/developer" />}
                >
                  PAT 관리
                </Button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2단계: 로컬 에이전트 연결 (복사형 온보딩 프롬프트 + 도구별 스니펫) */}
      <section id="step-connect" className="flex flex-col gap-4 scroll-mt-6">
        <div className="flex items-start gap-3">
          <span className="w-7 h-7 rounded-full bg-brand-loud text-brand-on-loud text-[13px] font-semibold flex items-center justify-center shrink-0 tabular-nums mt-0.5">
            2
          </span>
          <div className="flex flex-col gap-1 min-w-0">
            <h2 className="text-[17px] leading-6 font-semibold tracking-[-0.02em] text-normal m-0">
              로컬 에이전트 연결하기
            </h2>
            <p className="text-[13px] text-quiet m-0 leading-[1.6]">
              가장 쉬운 방법은 아래 온보딩 프롬프트를 그대로 복사해 로컬 에이전트에 붙여 넣는 거예요. 직접 설정할 수도 있어요.
            </p>
          </div>
        </div>

        {/* 워크스페이스별 서버 별칭 커스터마이징 */}
        <div className="rounded-field bg-surface-lowered/70 px-4 py-3 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="flex-1 min-w-0 max-w-[280px]">
            <Field label="MCP 서버 이름 (멀티 워크스페이스 구분용)">
              <TextField
                type="text"
                variant="outlined"
                size="s"
                value={serverAlias}
                onChange={(e) => onServerAliasChange(e.target.value)}
                placeholder="예: cowork-acme"
                className="font-mono text-[12.5px]"
              />
            </Field>
          </div>
          <p className="text-[12px] text-quiet m-0 leading-[1.5]">
            적용 중인 이름: <span className="font-mono text-normal font-medium">{effectiveAlias}</span>
            <br />
            아래 프롬프트와 설정 예시가 자동으로 바뀌어요.
          </p>
        </div>

        {/* 복사형 온보딩 프롬프트 (대표 CTA) */}
        <div className="rounded-box bg-surface-raised border border-surface overflow-hidden">
          <div className="px-4 py-2.5 bg-info-quiet border-b border-surface flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Icon name="sparkles" variant="duotone" size={15} className="text-info-on-quiet shrink-0" />
              <span className="text-[12.5px] font-semibold text-info-on-quiet truncate">
                에이전트에게 말로 시키기 (권장 · 터미널 불필요)
              </span>
            </div>
            <Button
              variant="filled"
              color="brand"
              size="xs"
              start={<Icon name="copy" size={13} />}
              onClick={() => void copyText(onboardingPrompt, "온보딩 프롬프트를 복사했어요.")}
              className="shrink-0"
            >
              프롬프트 복사
            </Button>
          </div>
          <pre className="px-4 py-4 font-mono text-[12px] leading-[1.7] text-normal whitespace-pre-wrap break-words m-0 bg-surface">
            {onboardingPrompt}
          </pre>
        </div>

        {/* 직접 설정 스니펫 토글 (선택 사항) */}
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="text-[12px] text-quiet">
            설정 파일이나 CLI 명령어를 직접 확인하고 싶으신가요?
          </span>
          <Button
            variant="plain"
            size="xs"
            onClick={() => setShowManualConfig((prev) => !prev)}
            aria-expanded={showManualConfig}
            className="shrink-0"
          >
            {showManualConfig ? "직접 설정 스니펫 숨기기" : "직접 설정 스니펫 보기 (선택)"}
          </Button>
        </div>

        {/* 직접 설정 스니펫 (도구별 탭 · 기본 접힘) */}
        {showManualConfig ? (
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
              onClick={() =>
                void copyText(
                  pluginInstallSnippets[agentTool],
                  "플러그인 설치 · 연결 설정을 복사했어요.",
                )
              }
              className="shrink-0 ml-3"
            >
              복사
            </Button>
          </div>

          <pre className="px-4 py-4 font-mono text-[12.5px] leading-[1.65] text-normal overflow-x-auto m-0">
            {pluginInstallSnippets[agentTool]}
          </pre>

          <div className="px-4 py-2.5 border-t border-surface bg-surface-lowered/50 flex items-center justify-between gap-2">
            <span className="text-[12px] text-quiet">
              브라우저 로그인을 못 쓰는 CI · 자동화 환경인가요?
            </span>
            <Button
              variant="plain"
              size="xs"
              onClick={() => setShowPatFallback((prev) => !prev)}
              aria-expanded={showPatFallback}
              className="shrink-0"
            >
              {showPatFallback ? "PAT 설정 숨기기" : "CI · 자동화용 PAT 설정 보기"}
            </Button>
          </div>

          {showPatFallback ? (
            <div className="px-4 py-3 border-t border-surface bg-surface-lowered flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] text-quiet">
                  환경 변수 참조 예시 (실물 토큰을 파일에 직접 적지 마세요)
                </span>
                <Button
                  variant="plain"
                  size="xs"
                  start={<Icon name="copy" size={12} />}
                  onClick={() =>
                    void copyText(patSnippets[agentTool], "PAT 연결 설정을 복사했어요.")
                  }
                  className="shrink-0"
                >
                  PAT 예시 복사
                </Button>
              </div>
              <pre className="font-mono text-[12px] leading-[1.6] text-normal overflow-x-auto m-0">
                {patSnippets[agentTool]}
              </pre>
            </div>
          ) : null}
        </div>
        ) : null}
      </section>

      {/* 3단계: 폴더 단위 멀티 워크스페이스 격리 */}
      <section id="step-isolate" className="flex flex-col gap-4 scroll-mt-6">
        <div className="flex items-start gap-3">
          <span className="w-7 h-7 rounded-full bg-brand-loud text-brand-on-loud text-[13px] font-semibold flex items-center justify-center shrink-0 tabular-nums mt-0.5">
            3
          </span>
          <div className="flex flex-col gap-1 min-w-0">
            <h2 className="text-[17px] leading-6 font-semibold tracking-[-0.02em] text-normal m-0">
              폴더 단위로 멀티 워크스페이스 격리하기
            </h2>
            <p className="text-[13px] text-quiet m-0 leading-[1.6]">
              여러 회사나 개인 프로젝트에 동시에 소속돼도 설정이 섞이지 않게 프로젝트 폴더마다 따로 연결해요.
            </p>
          </div>
        </div>

        {/* 시각 폴더 격리 다이어그램 */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {WORKSPACE_ISOLATION_EXAMPLES.map((ws) => (
            <div
              key={ws.folder}
              className="rounded-box bg-surface-raised border border-surface p-3.5 flex flex-col gap-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Icon name="folder" variant="duotone" size={15} className="text-normal shrink-0" />
                  <span className="font-mono text-[12px] font-semibold text-normal truncate">
                    {ws.folder}
                  </span>
                </div>
                <Badge size="xs" color="success" variant="filled">
                  {ws.badge}
                </Badge>
              </div>
              <div className="rounded-field bg-surface-lowered px-2.5 py-2 font-mono text-[11.5px] leading-[1.7] text-normal flex flex-col gap-0.5">
                <span className="flex items-center justify-between gap-2">
                  <span>.mcp.json</span>
                  <span className="text-quiet text-[10.5px]">로컬 전용</span>
                </span>
                <span>AGENTS.md</span>
                <span>.agents/skills/</span>
                <span>.agents/context.lock.json</span>
              </div>
              <div className="flex flex-col gap-0.5">
                <p className="text-[11.5px] text-quiet m-0">{ws.scope}</p>
                <p className="font-mono text-[11px] text-normal m-0">
                  서버 이름: {ws.alias}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* 2단 지식 전달 구조 & 전역 설정 도구 주의사항 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="rounded-field bg-surface-lowered/80 p-3.5 flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <Icon name="file-text" variant="duotone" size={15} className="text-normal shrink-0" />
              <span className="text-[12.5px] font-semibold text-normal">1층 · 로컬 파일 (상시 준수)</span>
            </div>
            <p className="text-[12px] text-quiet m-0 leading-[1.55]">
              팀 규칙(<span className="font-mono text-normal">docs/guides/*</span>)과 자주 쓰는 스킬(
              <span className="font-mono text-normal">.agents/skills/*</span>)은 프로젝트 폴더에 내려받아 매 턴 빠짐없이 따라요.
            </p>
          </div>
          <div className="rounded-field bg-surface-lowered/80 p-3.5 flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <Icon name="globe" variant="duotone" size={15} className="text-normal shrink-0" />
              <span className="text-[12.5px] font-semibold text-normal">2층 · Remote MCP (필요할 때)</span>
            </div>
            <p className="text-[12px] text-quiet m-0 leading-[1.55]">
              사내 지식베이스, 다른 플러그인 스킬, 실시간 도구는 필요할 때만 검색·호출해 컨텍스트를 가볍게 유지해요.
            </p>
          </div>
        </div>

        <div className="rounded-field bg-warning-quiet px-4 py-3 flex items-start gap-2.5">
          <Icon name="warning" variant="duotone" size={16} className="text-warning-on-quiet shrink-0 mt-0.5" />
          <p className="text-[12.5px] text-warning-on-quiet m-0 leading-[1.55]">
            전역 MCP 설정만 지원하는 도구는 반드시 워크스페이스별로 서버 이름을 나누고(예:{" "}
            <span className="font-mono">cowork-acme</span>, <span className="font-mono">cowork-studio</span>), 프로젝트 루트{" "}
            <span className="font-mono">AGENTS.md</span>에 어떤 서버 이름을 쓸지 명시해 주세요.
          </p>
        </div>
      </section>

      {/* 4단계: 연결 확인 및 단일 publish 배포 흐름 */}
      <section id="step-verify" className="flex flex-col gap-4 scroll-mt-6">
        <div className="flex items-start gap-3">
          <span className="w-7 h-7 rounded-full bg-brand-loud text-brand-on-loud text-[13px] font-semibold flex items-center justify-center shrink-0 tabular-nums mt-0.5">
            4
          </span>
          <div className="flex flex-col gap-1 min-w-0">
            <h2 className="text-[17px] leading-6 font-semibold tracking-[-0.02em] text-normal m-0">
              연결 확인 및 스냅샷 배포(publish) 흐름
            </h2>
            <p className="text-[13px] text-quiet m-0 leading-[1.6]">
              연결 상태를 점검한 뒤, 가이드와 스킬 모두 로컬·Git 원본에서 Cowork 스냅샷 허브로 배포하는 단일 흐름으로 관리해요.
            </p>
          </div>
        </div>

        {/* 시각 파이프라인: 로컬·Git 원본 → MCP/CI publish → Cowork 스냅샷 허브 */}
        <div className="rounded-box bg-surface-raised border border-surface p-4 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Icon name="workflow" variant="duotone" size={16} className="text-normal shrink-0" />
              <span className="text-[12.5px] font-semibold text-normal">
                가이드 · 스킬 단일 배포 흐름
              </span>
            </div>
            <Badge size="xs" color="neutral" variant="filled">
              Git 무의존 코어
            </Badge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr_auto_1fr] gap-2 items-center">
            <div className="rounded-field bg-surface-lowered px-3 py-3 flex flex-col gap-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <Icon name="git-branch" variant="duotone" size={14} className="text-normal shrink-0" />
                <span className="text-[12px] font-semibold text-normal">로컬 · Git 원본</span>
              </div>
              <p className="text-[11.5px] text-quiet m-0 leading-[1.45]">
                가이드(.md)와 스킬(SKILL.md · references/*)을 밖에서 수정·리뷰
              </p>
            </div>

            <Icon
              name="chevron-right"
              size={16}
              className="text-quiet shrink-0 justify-self-center rotate-90 sm:rotate-0"
            />

            <div className="rounded-field bg-surface-lowered px-3 py-3 flex flex-col gap-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <Icon name="upload" variant="duotone" size={14} className="text-normal shrink-0" />
                <span className="text-[12px] font-semibold text-normal">MCP · CI publish</span>
              </div>
              <p className="text-[11.5px] text-quiet m-0 leading-[1.45]">
                로컬 에이전트(MCP) 또는 CI(CLI)가 버전 스냅샷을 업로드
              </p>
            </div>

            <Icon
              name="chevron-right"
              size={16}
              className="text-quiet shrink-0 justify-self-center rotate-90 sm:rotate-0"
            />

            <div className="rounded-field bg-surface-lowered px-3 py-3 flex flex-col gap-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <Icon name="layers" variant="duotone" size={14} className="text-normal shrink-0" />
                <span className="text-[12px] font-semibold text-normal">Cowork 스냅샷 허브</span>
              </div>
              <p className="text-[11.5px] text-quiet m-0 leading-[1.45]">
                버전 스냅샷 + CAS 보관 및 팀·에이전트에 배포
              </p>
            </div>
          </div>

          <div className="rounded-field bg-surface border border-surface px-3 py-2 flex items-center justify-between gap-2">
            <span className="font-mono text-[11.5px] text-normal truncate">{publishSample}</span>
            <Button
              variant="plain"
              size="xs"
              start={<Icon name="copy" size={12} />}
              onClick={() => void copyText(publishSample, "publish 엔드포인트를 복사했어요.")}
              className="shrink-0"
            >
              복사
            </Button>
          </div>
        </div>

        {/* 연결 점검 체크리스트 + 빌더 도우미 안내 */}
        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface">
          <div className="py-3 flex items-start gap-2.5">
            <Icon name="check-circle" variant="duotone" size={16} className="text-success-on-quiet shrink-0 mt-0.5" />
            <p className="text-[12.5px] text-normal m-0 leading-[1.55]">
              로컬 에이전트에서 <span className="font-mono">cowork_check_drift</span>를 호출해 <span className="font-mono">up_to_date</span> 상태를 확인해요.
            </p>
          </div>
          <div className="py-3 flex items-start gap-2.5">
            <Icon name="check-circle" variant="duotone" size={16} className="text-success-on-quiet shrink-0 mt-0.5" />
            <p className="text-[12.5px] text-normal m-0 leading-[1.55]">
              <span className="font-mono">.gitignore</span>에 <span className="font-mono">.mcp.json</span>이 들어가 있고 토큰 원문이 저장소에 없는지 점검해요.
            </p>
          </div>
          <div className="py-3 flex items-start gap-2.5">
            <Icon name="bot" variant="duotone" size={16} className="text-normal shrink-0 mt-0.5" />
            <p className="text-[12.5px] text-quiet m-0 leading-[1.55]">
              도중 막히는 단계가 있으면 좌측 다이렉트 메시지의 <strong className="text-normal font-semibold">빌더 도우미</strong>에게 오류 문구를 붙여 넣어 바로 해결할 수 있어요.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
