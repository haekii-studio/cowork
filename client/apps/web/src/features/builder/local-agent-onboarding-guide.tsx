import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Badge,
  Button,
  Field,
  SegmentedControl,
  Table,
  Tabs,
  TabsList,
  TabsTab,
  TextField,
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
import {
  DocCalloutLine,
  DocCodeBlock,
  DocFlowDiagram,
  DocInlineCode,
  DocTimelineStep,
  useDocCopy,
} from "./docs/doc-primitives";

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

/**
 * 오픈 캔버스 + 1.5px 세로 타임라인 스텝퍼 기반의 fellow CLI 연결 가이드입니다.
 * 중첩 카드 없이 단일 평면 코드 블록, 헤어라인 표, 인라인 SVG 플로우 다이어그램만 사용합니다.
 */
export function LocalAgentOnboardingGuide({
  origin,
  serverAlias,
  onServerAliasChange,
}: LocalAgentOnboardingGuideProps) {
  const copyText = useDocCopy();
  const branding = useWorkspaceBranding();
  const [connectMode, setConnectMode] = useState<"cli" | "prompt">("cli");
  const [agentTool, setAgentTool] = useState<LocalAgentToolId>("claude");
  const [showPatFallback, setShowPatFallback] = useState(false);

  const cleanOrigin = origin.replace(/\/+$/, "");
  const effectiveAlias = normalizeServerAlias(serverAlias);

  const cliSnippets = useMemo(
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
  const activeToolLabel =
    AGENT_TABS.find((tab) => tab.id === agentTool)?.label ?? "Claude Code";

  return (
    <div className="flex flex-col gap-10">
      {/* 1단계: fellow CLI 로그인 */}
      <DocTimelineStep
        id="sec-prepare"
        step={1}
        title="fellow CLI 로그인"
        description="브라우저 OAuth 2.1로 1회 로그인하면 OS 키체인에 토큰이 안전하게 저장돼요. 개인 액세스 토큰(PAT)은 CI 자동화 환경에서만 써요."
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-field border border-surface bg-surface-lowered/40 px-4 py-3">
          <div className="min-w-0">
            <p className="text-[11.5px] text-quiet m-0">Fellow CLI 로그인 명령 (OAuth 2.1 · OS 키체인)</p>
            <p className="font-mono text-[13px] text-normal m-0 mt-0.5 truncate">
              {`fellow login --url ${cleanOrigin} --profile ${effectiveAlias}`}
            </p>
          </div>
          <Button
            variant="outlined"
            size="xs"
            start={<Icon name="copy" size={13} />}
            onClick={() =>
              void copyText(
                `fellow login --url ${cleanOrigin} --profile ${effectiveAlias}`,
                "로그인 명령을 복사했어요.",
              )
            }
            className="shrink-0 self-start sm:self-center"
          >
            명령 복사
          </Button>
        </div>

        <DocFlowDiagram
          ariaLabel="fellow CLI 3단계 연동 흐름"
          steps={[
            { title: "1. fellow login", subtitle: "브라우저 OAuth 2.1 승인" },
            { title: "2. fellow init / install", subtitle: "단일 원본 · 도구 심링크 자동 배치" },
            {
              title: "3. fellow pull --frozen",
              subtitle: "CI 드리프트 결정론적 차단",
              accent: "success",
            },
          ]}
        />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px] text-quiet pt-1 border-t border-surface">
          <span>새 팀원에게는 첫 3분 안내문을 메신저로 바로 전달하세요.</span>
          <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
            <Button
              variant="plain"
              size="xs"
              start={<Icon name="copy" size={12} />}
              onClick={() =>
                void copyText(teamInviteGuide, "팀원 초대 첫 3분 안내문을 복사했어요.")
              }
            >
              팀원 안내문 복사
            </Button>
            <Button variant="plain" size="xs" render={<Link to="/account/developer" />}>
              CI용 PAT 관리
            </Button>
          </div>
        </div>
      </DocTimelineStep>

      {/* 2단계: 프로젝트에 표준 스킬·규칙 배치 */}
      <DocTimelineStep
        id="sec-connect"
        step={2}
        title="프로젝트에 표준 자산 배치하기"
        description="프로필 별칭을 입력하면 아래 CLI 명령과 에이전트 안내 프롬프트가 실시간으로 바뀌어요."
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-3 border-b border-surface">
          <div className="w-full sm:w-64">
            <Field label="프로필 별칭 (멀티 워크스페이스 구분용)">
              <TextField
                type="text"
                variant="outlined"
                size="s"
                value={serverAlias}
                onChange={(e) => onServerAliasChange(e.target.value)}
                placeholder="예: fellow-acme"
                className="font-mono text-[12.5px]"
              />
            </Field>
          </div>

          <div className="shrink-0 self-start sm:self-end">
            <SegmentedControl
              label="연결 안내 방식"
              size="s"
              fit="content"
              value={connectMode}
              onValueChange={(value) => setConnectMode(value as "cli" | "prompt")}
              options={[
                { value: "cli", label: "직접 CLI 실행" },
                { value: "prompt", label: "에이전트 프롬프트" },
              ]}
            />
          </div>
        </div>

        {connectMode === "prompt" ? (
          <DocCodeBlock
            header={`에이전트에 붙여 넣을 fellow CLI 안내 (${effectiveAlias})`}
            code={onboardingPrompt}
            copyMessage="온보딩 프롬프트를 복사했어요."
          />
        ) : (
          <div className="flex flex-col gap-3">
            <div className="border-b border-surface">
              <Tabs
                value={agentTool}
                onValueChange={(value) => setAgentTool(value as LocalAgentToolId)}
                variant="plain"
                size="s"
                label="에이전트 도구 선택"
              >
                <TabsList className="gap-3">
                  {AGENT_TABS.map((tab) => (
                    <TabsTab key={tab.id} value={tab.id}>
                      {tab.label}
                    </TabsTab>
                  ))}
                </TabsList>
              </Tabs>
            </div>

            <DocCodeBlock
              header={`${activeToolLabel} 네이티브 배치 (${effectiveAlias})`}
              code={cliSnippets[agentTool]}
              copyMessage={`${activeToolLabel} 명령을 복사했어요.`}
            />

            <div className="flex flex-col gap-2 pt-1">
              <div className="flex items-center justify-between gap-2 text-[12.5px]">
                <span className="text-quiet">
                  브라우저 로그인을 못 쓰는 CI · 자동화 환경인가요?
                </span>
                <Button
                  variant="plain"
                  size="xs"
                  onClick={() => setShowPatFallback((prev) => !prev)}
                  aria-expanded={showPatFallback}
                  className="shrink-0"
                >
                  {showPatFallback ? "PAT 설정 숨기기" : "CI PAT 설정 보기"}
                </Button>
              </div>
              {showPatFallback ? (
                <DocCodeBlock
                  header={`CI · 헤드리스 환경변수 예시 (${effectiveAlias})`}
                  code={patSnippets[agentTool]}
                  copyMessage="CI 환경변수 설정을 복사했어요."
                />
              ) : null}
            </div>
          </div>
        )}
      </DocTimelineStep>

      {/* 3단계: 폴더 단위 격리 */}
      <DocTimelineStep
        id="sec-isolate"
        step={3}
        title="폴더 단위로 멀티 워크스페이스 격리하기"
        description="Git에는 .agents/skills/ 단일 원본과 .fellow/lock.json만 추적하고, 도구별 심링크와 .mcp.json은 .gitignore로 분리해요."
      >
        <Table size="m" layout="fixed">
          <thead>
            <tr>
              <th scope="col" className="w-[215px]">경로</th>
              <th scope="col">역할</th>
              <th scope="col" className="w-[140px] whitespace-nowrap">Git 추적</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="font-mono text-[12px] text-normal">.fellow/lock.json</td>
              <td className="text-quiet">동기화 버전 · SHA-256 해시 · 대상 어댑터 기준선</td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="success" variant="filled">
                  포함
                </Badge>
              </td>
            </tr>
            <tr>
              <td className="font-mono text-[12px] text-normal">AGENTS.md</td>
              <td className="text-quiet">프로젝트 규칙 라우팅 표와 불변 원칙</td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="success" variant="filled">
                  포함
                </Badge>
              </td>
            </tr>
            <tr>
              <td className="font-mono text-[12px] text-normal">.agents/skills/</td>
              <td className="text-quiet">단일 원본 스킬 폴더 (심링크로 타 도구 연결)</td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="success" variant="filled">
                  포함
                </Badge>
              </td>
            </tr>
            <tr>
              <td className="font-mono text-[12px] text-normal">.claude/skills/ · .mcp.json</td>
              <td className="text-quiet">도구별 로컬 심링크 · Cursor 규칙 · MCP 병합본</td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="warning" variant="filled">
                  제외 (.gitignore)
                </Badge>
              </td>
            </tr>
          </tbody>
        </Table>

        <DocCalloutLine tone="info" icon="info">
          공개 저장소에서는 <DocInlineCode>fellow init --no-server-url</DocInlineCode>로
          실행해 내부 서버 주소를 락파일에 남기지 않도록 설정할 수 있어요.
        </DocCalloutLine>
      </DocTimelineStep>

      {/* 4단계: 드리프트 점검 · CI 차단 */}
      <DocTimelineStep
        id="sec-verify"
        step={4}
        title="드리프트 점검 · CI 차단"
        description="CI와 로컬에서 동일한 해시 검증 명령으로 컨텍스트 불일치를 막아요."
        isLast
      >
        <DocFlowDiagram
          ariaLabel="Fellow 서버에서 로컬 및 CI 검증까지 이어지는 흐름"
          steps={[
            { title: "1. 서버 단일 원본", subtitle: "Git 동기화 또는 fellow publish" },
            { title: "2. fellow install / pull", subtitle: "SHA-256 캐시 · 네이티브 배치" },
            {
              title: "3. fellow pull --frozen",
              subtitle: "CI 드리프트 시 E_DRIFT_DETECTED",
              accent: "info",
            },
          ]}
        />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-field border border-surface bg-surface-lowered/40 px-4 py-3">
          <div className="min-w-0">
            <p className="text-[11.5px] text-quiet m-0">Git 호스팅 · 공개 저장소 연결 화면</p>
            <p className="font-mono text-[13px] text-normal m-0 mt-0.5 truncate">
              {`${cleanOrigin}/builder/sources`}
            </p>
          </div>
          <Button
            variant="outlined"
            size="xs"
            render={<Link to="/builder/sources" />}
            className="shrink-0 self-start sm:self-center"
          >
            소스 연결 열기
          </Button>
        </div>

        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface text-[13px]">
          <div className="py-3 flex items-start gap-2.5">
            <Icon
              name="check-circle"
              variant="duotone"
              size={16}
              className="text-success-on-quiet shrink-0 mt-0.5"
            />
            <span className="text-normal">
              <DocInlineCode>fellow drift -o json</DocInlineCode>으로 로컬 배치본과 서버 최신
              버전의 차이를 확인해요.
            </span>
          </div>
          <div className="py-3 flex items-start gap-2.5">
            <Icon
              name="check-circle"
              variant="duotone"
              size={16}
              className="text-success-on-quiet shrink-0 mt-0.5"
            />
            <span className="text-normal">
              CI에 <DocInlineCode>fellow pull --frozen -o json</DocInlineCode>을 추가해 수동
              수정을 결정론적으로 차단해요.
            </span>
          </div>
          <div className="py-3 flex items-start gap-2.5">
            <Icon name="bot" variant="duotone" size={16} className="text-quiet shrink-0 mt-0.5" />
            <span className="text-quiet">
              로컬 개선 사항은 <DocInlineCode>fellow propose</DocInlineCode>로 승인 큐에 올리거나
              권한자가 <DocInlineCode>fellow publish</DocInlineCode>로 바로 발행할 수 있어요.
            </span>
          </div>
        </div>
      </DocTimelineStep>
    </div>
  );
}
