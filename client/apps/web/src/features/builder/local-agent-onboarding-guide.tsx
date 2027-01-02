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
 * 오픈 캔버스 + 1.5px 세로 타임라인 스텝퍼 기반의 0단계 로컬 에이전트 OAuth 2.1 연결 가이드입니다.
 * 중첩 카드 없이 단일 평면 코드 블록, 헤어라인 표, 인라인 SVG 플로우 다이어그램만 사용합니다.
 */
export function LocalAgentOnboardingGuide({
  origin,
  serverAlias,
  onServerAliasChange,
}: LocalAgentOnboardingGuideProps) {
  const copyText = useDocCopy();
  const branding = useWorkspaceBranding();
  const [connectMode, setConnectMode] = useState<"prompt" | "cli">("prompt");
  const [agentTool, setAgentTool] = useState<LocalAgentToolId>("claude");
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
  const activeToolLabel =
    AGENT_TABS.find((tab) => tab.id === agentTool)?.label ?? "Claude Code";

  return (
    <div className="flex flex-col gap-10">
      {/* 1단계: 연결 준비하기 */}
      <DocTimelineStep
        id="sec-prepare"
        step={1}
        title="연결 준비하기"
        description="현재 워크스페이스의 Remote MCP 주소를 복사해 두세요. 개인 액세스 토큰(PAT)은 CI 자동화 환경에서만 써요."
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-field border border-surface bg-surface-lowered/40 px-4 py-3">
          <div className="min-w-0">
            <p className="text-[11.5px] text-quiet m-0">Remote MCP 주소 (OAuth 2.1 · 토큰 불필요)</p>
            <p className="font-mono text-[13px] text-normal m-0 mt-0.5 truncate">{mcpUrl}</p>
          </div>
          <Button
            variant="outlined"
            size="xs"
            start={<Icon name="copy" size={13} />}
            onClick={() => void copyText(mcpUrl, "MCP 주소를 복사했어요.")}
            className="shrink-0 self-start sm:self-center"
          >
            주소 복사
          </Button>
        </div>

        <DocFlowDiagram
          ariaLabel="OAuth 2.1 3단계 인증 흐름"
          steps={[
            { title: "1. MCP URL 등록", subtitle: "헤더·토큰 없이 주소만 입력" },
            { title: "2. 브라우저 1회 승인", subtitle: "OAuth 2.1 동의 화면 클릭" },
            {
              title: "3. 바로 사용",
              subtitle: "내 권한 범위 내 도구 호출",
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

      {/* 2단계: 도구 연결하기 */}
      <DocTimelineStep
        id="sec-connect"
        step={2}
        title="도구 연결하기"
        description="별칭을 입력하면 아래 프롬프트와 직접 CLI 설정이 실시간으로 바뀌어요."
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-3 border-b border-surface">
          <div className="w-full sm:w-64">
            <Field label="서버 별칭 (멀티 워크스페이스 구분용)">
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
              onValueChange={(value) => setConnectMode(value as "prompt" | "cli")}
              options={[
                { value: "prompt", label: "온보딩 프롬프트" },
                { value: "cli", label: "직접 CLI 설정" },
              ]}
            />
          </div>
        </div>

        {connectMode === "prompt" ? (
          <DocCodeBlock
            header={`에이전트에 붙여 넣을 온보딩 프롬프트 (${effectiveAlias})`}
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
              header={`${activeToolLabel} 직접 설정 (${effectiveAlias})`}
              code={pluginInstallSnippets[agentTool]}
              copyMessage={`${activeToolLabel} 설정을 복사했어요.`}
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
                  header={`${activeToolLabel} · 환경 변수 PAT 예시`}
                  code={patSnippets[agentTool]}
                  copyMessage="PAT 연결 설정을 복사했어요."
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
        description="여러 회사나 개인 프로젝트에 동시에 소속돼도 문맥이 섞이지 않게 단일 폴더 경계로 분리해요."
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
              <td className="font-mono text-[12px] text-normal">company-a/.mcp.json</td>
              <td className="text-quiet">
                회사 A 전용 MCP 연결 (<DocInlineCode>{`${effectiveAlias}-acme`}</DocInlineCode>)
              </td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="warning" variant="filled">
                  제외 (.gitignore)
                </Badge>
              </td>
            </tr>
            <tr>
              <td className="font-mono text-[12px] text-normal">company-a/AGENTS.md</td>
              <td className="text-quiet">프로젝트 규칙 라우팅 표와 불변 원칙</td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="success" variant="filled">
                  포함
                </Badge>
              </td>
            </tr>
            <tr>
              <td className="font-mono text-[12px] text-normal">company-a/.agents/skills/</td>
              <td className="text-quiet">단일 원본 스킬 폴더 (심링크로 타 도구 연결)</td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="success" variant="filled">
                  포함
                </Badge>
              </td>
            </tr>
            <tr>
              <td className="font-mono text-[12px] text-normal">.agents/context.lock.json</td>
              <td className="text-quiet">동기화 버전·해시 및 드리프트 기준선</td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="success" variant="filled">
                  포함
                </Badge>
              </td>
            </tr>
          </tbody>
        </Table>

        <DocCalloutLine tone="warning" icon="warning">
          전역 MCP 설정만 지원하는 도구는 워크스페이스별로 서버 이름을 나누고, 프로젝트 루트{" "}
          <DocInlineCode>AGENTS.md</DocInlineCode>에 어떤 별칭을 쓸지 적어 주세요.
        </DocCalloutLine>
      </DocTimelineStep>

      {/* 4단계: 연결 확인 · Git 동기화 흐름 */}
      <DocTimelineStep
        id="sec-verify"
        step={4}
        title="연결 확인 · Git 동기화 흐름"
        description="플러그인 원본은 Git 저장소에만 두고, Fellow가 5분 자동 폴링·웹훅·지금 동기화로 읽어 와요."
        isLast
      >
        <DocFlowDiagram
          ariaLabel="Git 저장소에서 Fellow로 자동 동기화되는 파이프라인"
          steps={[
            { title: "1. Git 저장소 푸시", subtitle: ".fellow-plugin/plugin.json" },
            { title: "2. 자동 동기화", subtitle: "5분 폴링 · 웹훅 · 지금 동기화" },
            {
              title: "3. Fellow 반영",
              subtitle: "로고 변환 · 비밀키 차단 · 재승인",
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
              로컬 에이전트에서 <DocInlineCode>fellow_check_drift</DocInlineCode> 호출 시{" "}
              <DocInlineCode>up_to_date</DocInlineCode> 상태를 확인해요.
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
              <DocInlineCode>.gitignore</DocInlineCode>에{" "}
              <DocInlineCode>.env</DocInlineCode> · <DocInlineCode>.mcp.json</DocInlineCode> 포함
              및 실제 비밀키 미커밋 여부를 점검해요.
            </span>
          </div>
          <div className="py-3 flex items-start gap-2.5">
            <Icon name="bot" variant="duotone" size={16} className="text-quiet shrink-0 mt-0.5" />
            <span className="text-quiet">
              막히는 단계가 있으면 좌측 다이렉트 메시지의{" "}
              <strong className="font-semibold text-normal">빌더 도우미</strong>에게 오류
              문구를 붙여 넣어 바로 해결할 수 있어요.
            </span>
          </div>
        </div>
      </DocTimelineStep>
    </div>
  );
}
