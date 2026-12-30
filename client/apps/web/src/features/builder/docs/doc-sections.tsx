import { Link } from "@tanstack/react-router";
import { Badge, Button, Table } from "@haekii-studio/ui-react";
import { OAUTH_SCOPE_LIST } from "@/shared/lib/oauth-scopes";
import { Icon } from "@/shared/ui/icon";
import {
  buildOnboardingPrompt,
  buildTeamInviteGuide,
  normalizeServerAlias,
  type BuilderDocSectionId,
} from "../docs-content";
import {
  DocCalloutLine,
  DocCodeBlock,
  DocFlowDiagram,
  DocInlineCode,
  DocSectionHeading,
  useDocCopy,
} from "./doc-primitives";

export interface DocSectionContentProps {
  sectionId: Exclude<BuilderDocSectionId, "local-agents">;
  origin: string;
  serverAlias: string;
  workspaceName: string;
}

/**
 * `local-agents`를 제외한 9개 빌더 가이드 문서 본문을 오픈 캔버스 규약으로 렌더링합니다.
 */
export function DocSectionContent({
  sectionId,
  origin,
  serverAlias,
  workspaceName,
}: DocSectionContentProps) {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const mcpUrl = `${cleanOrigin}/mcp`;
  const alias = normalizeServerAlias(serverAlias);

  switch (sectionId) {
    case "getting-started":
      return <GettingStartedDoc mcpUrl={mcpUrl} />;
    case "quickstart":
      return (
        <QuickstartDoc
          origin={cleanOrigin}
          mcpUrl={mcpUrl}
          serverAlias={alias}
          workspaceName={workspaceName}
        />
      );
    case "workspace-isolation":
      return <WorkspaceIsolationDoc serverAlias={alias} />;
    case "troubleshooting":
      return <TroubleshootingDoc />;
    case "build-skills":
      return <BuildSkillsDoc origin={cleanOrigin} />;
    case "build-app":
      return <BuildAppDoc />;
    case "build-mcp":
      return <BuildMcpDoc />;
    case "reference":
      return <ReferenceDoc mcpUrl={mcpUrl} />;
    case "oauth-scopes":
      return <OAuthScopesDoc />;
  }
}

function GettingStartedDoc({ mcpUrl }: { mcpUrl: string }) {
  const copyText = useDocCopy();

  return (
    <div className="flex flex-col gap-10">
      <section id="sec-two-axes" className="flex flex-col gap-4 scroll-mt-8">
        <DocSectionHeading>1. 코워크 안과 밖 2축 구조</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          Cowork는 팀의 일상 협업 공간(코워크 안)과 로컬 코딩 에이전트 개발 환경(코워크 밖)을
          하나의 지식·플러그인 허브로 연결해요.
        </p>

        <div className="overflow-x-auto py-1">
          <svg
            viewBox="0 0 680 184"
            className="w-full min-w-[520px] h-auto"
            role="img"
            aria-label="코워크 안과 밖을 잇는 스냅샷 허브 구조도"
          >
            {/* 좌: 코워크 안 */}
            <rect
              x="2"
              y="12"
              width="202"
              height="160"
              rx="10"
              fill="var(--hkui-sys-color-surface-lowered)"
              fillOpacity="0.4"
              stroke="var(--hkui-sys-color-surface-border)"
              strokeWidth="1.25"
            />
            <text x="20" y="38" fontSize="13" fontWeight="600" fill="var(--hkui-sys-color-text-normal)">
              코워크 안 (웹 · 앱)
            </text>
            <text x="20" y="62" fontSize="11.5" fill="var(--hkui-sys-color-text-quiet)">
              채널 · DM 협업과 사내 앱 UI
            </text>
            <text x="20" y="84" fontSize="11.5" fill="var(--hkui-sys-color-text-quiet)">
              워크스페이스 에이전트 (스킬·MCP)
            </text>
            <text x="20" y="106" fontSize="11.5" fill="var(--hkui-sys-color-text-quiet)">
              승인 기반 지식베이스 축적
            </text>
            <rect
              x="20"
              y="126"
              width="166"
              height="28"
              rx="6"
              fill="var(--hkui-sys-color-surface-default)"
              stroke="var(--hkui-sys-color-surface-border)"
              strokeWidth="1"
            />
            <text x="34" y="144" fontSize="11" fill="var(--hkui-sys-color-text-normal)">
              내부 *Facade 직접 호출
            </text>

            {/* 중앙: Cowork 스냅샷 허브 */}
            <rect
              x="239"
              y="12"
              width="202"
              height="160"
              rx="10"
              fill="var(--hkui-sys-color-surface-lowered)"
              fillOpacity="0.7"
              stroke="var(--hkui-sys-color-info-fill-loud)"
              strokeWidth="1.5"
            />
            <text x="257" y="38" fontSize="13" fontWeight="600" fill="var(--hkui-sys-color-text-normal)">
              Cowork 스냅샷 허브
            </text>
            <text x="257" y="64" fontSize="11.5" fill="var(--hkui-sys-color-text-quiet)">
              단일 패키지 플러그인
            </text>
            <text x="257" y="86" fontSize="11.5" fill="var(--hkui-sys-color-text-quiet)">
              버전 스냅샷 + CAS 보관
            </text>
            <text x="257" y="108" fontSize="11.5" fill="var(--hkui-sys-color-text-quiet)">
              지식베이스 (온톨로지)
            </text>
            <rect
              x="257"
              y="126"
              width="166"
              height="28"
              rx="6"
              fill="var(--hkui-sys-color-surface-default)"
              stroke="var(--hkui-sys-color-surface-border)"
              strokeWidth="1"
            />
            <text x="275" y="144" fontSize="11" fill="var(--hkui-sys-color-text-normal)">
              Git 무의존 코어 설계
            </text>

            {/* 우: 코워크 밖 */}
            <rect
              x="476"
              y="12"
              width="202"
              height="160"
              rx="10"
              fill="var(--hkui-sys-color-surface-lowered)"
              fillOpacity="0.4"
              stroke="var(--hkui-sys-color-surface-border)"
              strokeWidth="1.25"
            />
            <text x="494" y="38" fontSize="13" fontWeight="600" fill="var(--hkui-sys-color-text-normal)">
              코워크 밖 (로컬 · CI)
            </text>
            <text x="494" y="62" fontSize="11.5" fill="var(--hkui-sys-color-text-quiet)">
              Claude Code · Codex
            </text>
            <text x="494" y="84" fontSize="11.5" fill="var(--hkui-sys-color-text-quiet)">
              Antigravity · Cursor
            </text>
            <text x="494" y="106" fontSize="11.5" fill="var(--hkui-sys-color-text-quiet)">
              로컬 · Git 원본 작성 및 리뷰
            </text>
            <rect
              x="494"
              y="126"
              width="166"
              height="28"
              rx="6"
              fill="var(--hkui-sys-color-surface-default)"
              stroke="var(--hkui-sys-color-surface-border)"
              strokeWidth="1"
            />
            <text x="514" y="144" fontSize="11" fill="var(--hkui-sys-color-text-normal)">
              Remote MCP (/mcp)
            </text>

            {/* 연결선 */}
            <line
              x1="206"
              y1="92"
              x2="237"
              y2="92"
              stroke="var(--hkui-sys-color-text-quiet)"
              strokeWidth="1.5"
            />
            <path
              d="M212 87l-6 5 6 5M231 87l6 5-6 5"
              fill="none"
              stroke="var(--hkui-sys-color-text-quiet)"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <line
              x1="443"
              y1="92"
              x2="474"
              y2="92"
              stroke="var(--hkui-sys-color-text-quiet)"
              strokeWidth="1.5"
            />
            <path
              d="M449 87l-6 5 6 5M468 87l6 5-6 5"
              fill="none"
              stroke="var(--hkui-sys-color-text-quiet)"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-field border border-surface bg-surface-lowered/40 px-4 py-3">
          <div className="min-w-0">
            <p className="text-[11.5px] text-quiet m-0">현재 워크스페이스 Remote MCP 주소</p>
            <p className="font-mono text-[12.5px] text-normal m-0 mt-0.5 truncate">{mcpUrl}</p>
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
      </section>

      <section id="sec-single-package" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>2. 단일 패키지 플러그인 모델</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          플러그인 1개는 독립 설치·연결 패키지예요. 아래 세 가지 구성 요소를 목적에 맞게
          자유롭게 조합할 수 있으며, 앱 UI로 시작한 패키지에도 언제든 스킬이나 MCP를 함께
          붙일 수 있어요.
        </p>

        <Table size="m" layout="fixed">
          <thead>
            <tr>
              <th scope="col" className="w-[140px]">구성 요소</th>
              <th scope="col" className="w-[76px] whitespace-nowrap">개수</th>
              <th scope="col">역할</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="font-medium text-normal whitespace-nowrap">앱 화면 (UI)</td>
              <td className="font-mono text-[12px] text-quiet whitespace-nowrap">0~1</td>
              <td className="text-quiet">
                워크스페이스 사이드바에서 여는 외부 웹 제품 화면이에요. OAuth 2.0 PKCE SSO로
                1클릭 로그인을 붙일 수 있어요.
              </td>
            </tr>
            <tr>
              <td className="font-medium text-normal whitespace-nowrap">스킬 폴더</td>
              <td className="font-mono text-[12px] text-quiet whitespace-nowrap">0~N</td>
              <td className="text-quiet">
                <DocInlineCode>.agents/skills/&lt;slug&gt;/</DocInlineCode> 규격의 지침·참고
                파일이에요. <DocInlineCode>requires</DocInlineCode> 역량에 따라 에이전트별
                실행 자격이 자동으로 결정돼요.
              </td>
            </tr>
            <tr>
              <td className="font-medium text-normal whitespace-nowrap">원격 MCP</td>
              <td className="font-mono text-[12px] text-quiet whitespace-nowrap">0~N</td>
              <td className="text-quiet">
                Streamable HTTP 또는 SSE 도구 서버예요. 웹 에이전트와 로컬 에이전트가 외부
                데이터·동작을 안전하게 호출해요.
              </td>
            </tr>
          </tbody>
        </Table>
      </section>

      <section id="sec-entry-points" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>3. 시작 진입점 2가지</DocSectionHeading>
        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface">
          <Link
            to="/builder/docs/local-agents"
            search={{ section: "local-agents" }}
            className="py-4 flex items-center justify-between gap-4 group"
          >
            <div className="flex items-start gap-3 min-w-0">
              <Icon name="plug" variant="duotone" size={18} className="text-normal shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-normal group-hover:underline m-0">
                  0단계 시각 가이드로 연결하기
                </p>
                <p className="text-[13px] text-quiet m-0 mt-0.5 leading-[1.55]">
                  OAuth 2.1 브라우저 로그인부터 폴더 단위 격리, 스냅샷 publish까지 4단계로 따라
                  해요.
                </p>
              </div>
            </div>
            <Icon name="chevron-right" size={16} className="text-quiet shrink-0" />
          </Link>

          <div className="py-4 flex items-start gap-3">
            <Icon name="bot" variant="duotone" size={18} className="text-normal shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-[14px] font-semibold text-normal m-0">
                빌더 도우미 DM에서 질문하기
              </p>
              <p className="text-[13px] text-quiet m-0 mt-0.5 leading-[1.55]">
                환경 설정이나 스킬 작성 중 막힌 단계가 있으면 좌측 다이렉트 메시지의{" "}
                <strong className="font-semibold text-normal">빌더 도우미</strong>에게 오류
                문구를 그대로 붙여 넣어 해결하세요.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function QuickstartDoc({
  origin,
  mcpUrl,
  serverAlias,
  workspaceName,
}: {
  origin: string;
  mcpUrl: string;
  serverAlias: string;
  workspaceName: string;
}) {
  const prompt = buildOnboardingPrompt({ origin, serverAlias });
  const inviteGuide = buildTeamInviteGuide({ origin, workspaceName, serverAlias });

  return (
    <div className="flex flex-col gap-10">
      <section id="sec-checklist" className="flex flex-col gap-4 scroll-mt-8">
        <DocSectionHeading>1. 3분 체크리스트</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          로컬 에이전트를 처음 연결하는 경우 아래 4개 항목만 순서대로 끝내면 준비가 완료돼요.
        </p>

        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface">
          {[
            {
              step: "1",
              title: "초대 수락 및 웹 로그인 확인",
              desc: `${origin} 에 로그인하고 좌측 다이렉트 메시지에 온 시스템 도우미 환영 메시지를 확인해요.`,
            },
            {
              step: "2",
              title: "온보딩 프롬프트 붙여 넣기",
              desc: "터미널을 직접 열 필요 없어요. 쓰는 로컬 에이전트 채팅창에 아래 프롬프트를 그대로 보내세요.",
            },
            {
              step: "3",
              title: "브라우저 OAuth 2.1 동의 1회 승인",
              desc: `첫 호출 시 열리는 브라우저 창에서 ${mcpUrl} 연결 허용을 한 번만 눌러요.`,
            },
            {
              step: "4",
              title: "동기화 · 연결 상태 점검",
              desc: "ontology_pinned_summary 와 cowork_check_drift 호출이 정상 응답하는지 확인해요.",
            },
          ].map((item) => (
            <div key={item.step} className="py-3.5 flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-surface-lowered text-normal text-[12px] font-semibold inline-flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                {item.step}
              </span>
              <div className="min-w-0">
                <p className="text-[13.5px] font-semibold text-normal m-0">{item.title}</p>
                <p className="text-[13px] text-quiet m-0 mt-0.5 leading-[1.55]">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>

        <DocCodeBlock
          header={`온보딩 프롬프트 (${serverAlias})`}
          code={prompt}
          copyMessage="온보딩 프롬프트를 복사했어요."
        />
      </section>

      <section id="sec-first-prompt" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>2. 첫 질문 예시</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          연결이 끝났다면 로컬 에이전트 또는 웹의 <DocInlineCode>@시스템 도우미</DocInlineCode>에게
          아래처럼 바로 말을 걸어 보세요.
        </p>
        <DocCodeBlock
          header="연결 확인용 첫 질문"
          code={[
            "우리 팀 지식베이스 핵심 항목을 요약해 줘.",
            "현재 프로젝트 폴더의 규칙·스킬이 최신인지 cowork_check_drift로 점검해 줘.",
          ].join("\n")}
          copyMessage="첫 질문 예시를 복사했어요."
        />
      </section>

      <section id="sec-invite-guide" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>3. 새 팀원 초대 안내문</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          새로 합류한 팀원에게 메신저로 그대로 전달할 수 있는 3분 시작 안내문이에요.
        </p>
        <DocCodeBlock
          header="메신저 전달용 안내문"
          code={inviteGuide}
          copyMessage="팀원 초대 안내문을 복사했어요."
        />
      </section>
    </div>
  );
}

function WorkspaceIsolationDoc({ serverAlias }: { serverAlias: string }) {
  const tree = [
    "projects/",
    "  company-a/",
    `    .mcp.json                   # ${serverAlias}-acme (.gitignore 제외)`,
    "    AGENTS.md                   # 회사 A 규칙 라우팅 표 · 별칭 명시",
    "    .agents/",
    "      skills/                   # 단일 원본 스킬 폴더 (Git 포함)",
    "      context.lock.json         # 동기화 버전 · 해시 기준선",
    "    .claude/skills/             # 로컬 심링크 (.gitignore 제외)",
    "    .cursor/skills/             # 로컬 심링크 (.gitignore 제외)",
    "  company-b/",
    `    .mcp.json                   # ${serverAlias}-studio (.gitignore 제외)`,
    "    AGENTS.md                   # 회사 B 규칙 라우팅 표 · 별칭 명시",
    "    .agents/",
    "      skills/",
    "      context.lock.json",
  ].join("\n");

  return (
    <div className="flex flex-col gap-10">
      <section id="sec-folder-tree" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>1. 권장 멀티 워크스페이스 폴더 트리</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          한 사람이 회사 A, 회사 B, 개인 프로젝트에 동시에 소속돼도 문맥이 섞이지 않도록
          프로젝트 폴더를 루트 경계로 삼아요.
        </p>
        <DocCodeBlock
          header="프로젝트별 격리 디렉토리 구조"
          code={tree}
          copyMessage="폴더 트리 예시를 복사했어요."
        />
      </section>

      <section id="sec-file-roles" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>2. 파일별 역할 · Git 추적 여부</DocSectionHeading>
        <Table size="m" layout="fixed">
          <thead>
            <tr>
              <th scope="col" className="w-[210px]">경로</th>
              <th scope="col">역할</th>
              <th scope="col" className="w-[140px] whitespace-nowrap">Git 추적</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="font-mono text-[12px] text-normal">.mcp.json</td>
              <td className="text-quiet">현재 폴더 전용 Remote MCP 주소와 서버 별칭</td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="warning" variant="filled">
                  제외 (.gitignore)
                </Badge>
              </td>
            </tr>
            <tr>
              <td className="font-mono text-[12px] text-normal">AGENTS.md</td>
              <td className="text-quiet">팀 불변 원칙과 필수 읽기 라우팅 표</td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="success" variant="filled">
                  포함
                </Badge>
              </td>
            </tr>
            <tr>
              <td className="font-mono text-[12px] text-normal">.agents/skills/</td>
              <td className="text-quiet">단일 원본 스킬 폴더 (심링크로 타 도구에 공유)</td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="success" variant="filled">
                  포함
                </Badge>
              </td>
            </tr>
            <tr>
              <td className="font-mono text-[12px] text-normal">.agents/context.lock.json</td>
              <td className="text-quiet">동기화 버전·해시 및 드리프트 점검 기준선</td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="success" variant="filled">
                  포함
                </Badge>
              </td>
            </tr>
            <tr>
              <td className="font-mono text-[12px] text-normal">.claude/skills/ 등</td>
              <td className="text-quiet">로컬 에이전트별 호환 심링크 · 정션 경로</td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="warning" variant="filled">
                  제외 (.gitignore)
                </Badge>
              </td>
            </tr>
          </tbody>
        </Table>
      </section>

      <section id="sec-two-layers" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>3. 2단 지식 전달 구조</DocSectionHeading>
        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface">
          <div className="py-3.5 flex flex-col gap-1">
            <p className="text-[13.5px] font-semibold text-normal m-0">
              1층 · 로컬 파일 (상시 준수)
            </p>
            <p className="text-[13px] text-quiet m-0 leading-[1.6]">
              코딩 규칙과 자주 쓰는 스킬(<DocInlineCode>.agents/skills/*</DocInlineCode>)은
              프로젝트 폴더에 내려받아 매 턴 빠짐없이 따르도록 해요.
            </p>
          </div>
          <div className="py-3.5 flex flex-col gap-1">
            <p className="text-[13.5px] font-semibold text-normal m-0">
              2층 · Remote MCP (필요할 때 조회)
            </p>
            <p className="text-[13px] text-quiet m-0 leading-[1.6]">
              사내 지식베이스, 다른 플러그인 스킬, 실시간 외부 도구는 필요할 때 검색·호출해
              컨텍스트 창을 가볍게 유지해요.
            </p>
          </div>
        </div>
      </section>

      <section id="sec-global-tools" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>4. 전역 설정만 지원하는 도구 주의사항</DocSectionHeading>
        <DocCalloutLine tone="warning" icon="warning">
          전역 MCP 설정 파일만 읽는 도구를 쓸 때는 반드시 워크스페이스별로 서버 이름을 다르게
          지정하고(예: <DocInlineCode>cowork-acme</DocInlineCode>,{" "}
          <DocInlineCode>cowork-studio</DocInlineCode>), 각 프로젝트 루트{" "}
          <DocInlineCode>AGENTS.md</DocInlineCode>에 사용할 서버 별칭을 적어 두세요.
        </DocCalloutLine>
      </section>
    </div>
  );
}

function TroubleshootingDoc() {
  return (
    <div className="flex flex-col gap-10">
      <section id="sec-diagnosis" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>1. 증상별 진단 표</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          로컬 연결과 플러그인 실행 중 자주 겪는 오류와 해결 방법을 정리했어요.
        </p>

        <Table size="m" layout="fixed">
          <thead>
            <tr>
              <th scope="col" className="w-[170px]">증상</th>
              <th scope="col" className="w-[210px]">원인</th>
              <th scope="col">해결 방법</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="font-medium text-normal">OAuth 브라우저가 열리지 않아요</td>
              <td className="text-quiet">원격 SSH · 헤드리스 환경이거나 기본 브라우저 미지정</td>
              <td className="text-quiet">
                터미널에 표시된 인증 URL을 직접 열어 승인하세요. 브라우저를 쓸 수 없는 CI
                환경은 PAT(<DocInlineCode>Authorization: Bearer</DocInlineCode>)를 쓰세요.
              </td>
            </tr>
            <tr>
              <td className="font-medium text-normal">401 / 403 오류</td>
              <td className="text-quiet">토큰 만료, 폐기, 또는 필요한 OAuth 스코프 누락</td>
              <td className="text-quiet">
                로컬 에이전트에서 MCP 재로그인을 진행하고,{" "}
                <DocInlineCode>OAuth 스코프 · 권한</DocInlineCode> 표와 본인 역할 권한을 함께
                확인해 주세요.
              </td>
            </tr>
            <tr>
              <td className="font-medium text-normal">프로젝트 격리 마커 불일치</td>
              <td className="text-quiet">
                <DocInlineCode>.mcp.json</DocInlineCode> 주소나 별칭이 현재 폴더{" "}
                <DocInlineCode>AGENTS.md</DocInlineCode>와 다름
              </td>
              <td className="text-quiet">
                두 파일의 워크스페이스 주소와 서버 별칭을 일치시킨 뒤{" "}
                <DocInlineCode>cowork_check_drift</DocInlineCode>를 다시 호출하세요.
              </td>
            </tr>
            <tr>
              <td className="font-medium text-normal">스킬이 비활성(미충족)으로 표시돼요</td>
              <td className="text-quiet">
                스킬 <DocInlineCode>requires</DocInlineCode> 역량(예:{" "}
                <DocInlineCode>filesystem</DocInlineCode>,{" "}
                <DocInlineCode>mcp:cloudflare</DocInlineCode>)이 현재 에이전트에 없음
              </td>
              <td className="text-quiet">
                플러그인 연결 자체는 정상이에요. 미충족 역량을 제공하는 도구·원격 MCP를
                에이전트에 추가하면 자동으로 활성 전환돼요.
              </td>
            </tr>
            <tr>
              <td className="font-medium text-normal">MCP 도구 목록이 예전 그대로예요</td>
              <td className="text-quiet">
                <DocInlineCode>listTools()</DocInlineCode> 캐시가 갱신되지 않음
              </td>
              <td className="text-quiet">
                빌더의 <strong className="font-medium text-normal">연결 테스트</strong>를
                실행하거나 <DocInlineCode>POST /api/v1/plugins/:slug/refresh-mcp-tools</DocInlineCode>
                를 호출하세요.
              </td>
            </tr>
          </tbody>
        </Table>
      </section>

      <section id="sec-verify-cmds" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>2. 빠른 상태 점검 항목</DocSectionHeading>
        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface text-[13px]">
          <div className="py-3 flex items-start gap-2.5">
            <Icon
              name="check-circle"
              variant="duotone"
              size={16}
              className="text-success-on-quiet shrink-0 mt-0.5"
            />
            <span className="text-normal">
              Antigravity 설정은 <DocInlineCode>url</DocInlineCode>이 아니라{" "}
              <DocInlineCode>serverUrl</DocInlineCode> 키를 사용했나요?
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
              <DocInlineCode>.mcp.json</DocInlineCode>이 들어 있고 원문 토큰이 저장소에
              커밋되지 않았나요?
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
              <Link to="/builder/tester" className="underline text-normal font-medium">
                연결 테스트
              </Link>
              에서 <DocInlineCode>_cowork</DocInlineCode> 기본 도구가 정상 응답하나요?
            </span>
          </div>
        </div>
      </section>

      <section id="sec-ask-helper" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>3. 빌더 도우미에 바로 묻기</DocSectionHeading>
        <DocCalloutLine tone="info" icon="bot">
          점검표로 해결되지 않으면 좌측 다이렉트 메시지의{" "}
          <strong className="font-semibold text-normal">빌더 도우미</strong>에게 오류 문구와 사용
          중인 도구(Claude Code · Codex · Antigravity)를 함께 붙여 넣어 주세요.
        </DocCalloutLine>
      </section>
    </div>
  );
}

function BuildSkillsDoc({ origin }: { origin: string }) {
  const dirTree = [
    ".agents/skills/",
    "  backend-engineering/",
    "    SKILL.md                    # 진입점 (선로드 description + 본문)",
    "    references/",
    "      directory-structure.md    # 온디맨드 참조 문서",
    "      error-handling.md",
    "  erd-to-ddd/",
    "    SKILL.md                    # requires: [none] 순수 설계 스킬",
  ].join("\n");

  const frontmatterSample = [
    "---",
    "name: backend-engineering",
    "description: 백엔드 API · 오류 처리 · 트랜잭션 구현 기준",
    "version: 0.3.2",
    "metadata:",
    "  cowork:",
    "    requires:",
    "      - filesystem",
    "      - shell",
    "---",
    "",
    "# 순수 지식·설계 스킬은 none을 선언해요",
    "# metadata.cowork.requires: [none]",
  ].join("\n");

  const publishCmd = [
    `curl -X POST ${origin}/api/v1/catalog/items/skill/backend-engineering/revisions \\`,
    '  -H "Authorization: Bearer $COWORK_TOKEN" \\',
    '  -H "Content-Type: application/json" \\',
    '  -d \'{ "version": "0.3.3" }\'',
  ].join("\n");

  return (
    <div className="flex flex-col gap-10">
      <section id="sec-dir-spec" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>1. 단일 원본 디렉토리 규격</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          하나의 플러그인 패키지 안에 여러 스킬 폴더를 담을 수 있어요. Git으로 추적하는
          원본은 <DocInlineCode>.agents/skills/&lt;slug&gt;/</DocInlineCode> 한곳으로
          통일해요.
        </p>
        <DocCodeBlock
          header=".agents/skills/"
          code={dirTree}
          copyMessage="스킬 디렉토리 구조를 복사했어요."
        />
      </section>

      <section id="sec-requires-tokens" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>2. 영문 requires 토큰 규격</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          기존 <DocInlineCode>runtime: workspace | assistant</DocInlineCode> 방식은 스킬
          하나만 코딩 도구를 써도 패키지 전체 연결이 막혔어요. 이제는 스킬마다 영문{" "}
          <DocInlineCode>requires</DocInlineCode> 토큰을 선언해 연결과 실행 자격을
          분리해요.
        </p>

        <Table size="m" layout="fixed">
          <thead>
            <tr>
              <th scope="col" className="w-[145px]">토큰</th>
              <th scope="col">의미</th>
              <th scope="col" className="w-[130px] whitespace-nowrap">웹 에이전트</th>
              <th scope="col" className="w-[130px] whitespace-nowrap">로컬 에이전트</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <Badge size="xs" color="success" variant="filled" className="font-mono">
                  none
                </Badge>
              </td>
              <td className="text-quiet">추가 도구 불필요 (순수 지식 · 설계 · 리뷰)</td>
              <td className="text-success-on-quiet font-medium whitespace-nowrap">즉시 활성</td>
              <td className="text-success-on-quiet font-medium whitespace-nowrap">즉시 활성</td>
            </tr>
            <tr>
              <td>
                <Badge size="xs" color="info" variant="filled" className="font-mono">
                  filesystem
                </Badge>
              </td>
              <td className="text-quiet">저장소 파일 읽기 · 쓰기</td>
              <td className="text-quiet whitespace-nowrap">도구 연결 시 활성</td>
              <td className="text-success-on-quiet font-medium whitespace-nowrap">즉시 활성</td>
            </tr>
            <tr>
              <td>
                <Badge size="xs" color="info" variant="filled" className="font-mono">
                  shell
                </Badge>
              </td>
              <td className="text-quiet">터미널 명령 · 테스트 실행</td>
              <td className="text-quiet whitespace-nowrap">샌드박스 연결 시</td>
              <td className="text-success-on-quiet font-medium whitespace-nowrap">즉시 활성</td>
            </tr>
            <tr>
              <td>
                <Badge size="xs" color="info" variant="filled" className="font-mono">
                  git
                </Badge>
              </td>
              <td className="text-quiet">브랜치 · 커밋 · 태그 작업</td>
              <td className="text-quiet whitespace-nowrap">도구 연결 시 활성</td>
              <td className="text-success-on-quiet font-medium whitespace-nowrap">즉시 활성</td>
            </tr>
            <tr>
              <td>
                <Badge size="xs" color="neutral" variant="filled" className="font-mono">
                  bin:&lt;cli&gt;
                </Badge>
              </td>
              <td className="text-quiet">
                특정 CLI 바이너리 (예: <DocInlineCode>bin:gh</DocInlineCode>)
              </td>
              <td className="text-quiet whitespace-nowrap">미충족 사유 표시</td>
              <td className="text-quiet whitespace-nowrap">설치 시 활성</td>
            </tr>
            <tr>
              <td>
                <Badge size="xs" color="neutral" variant="filled" className="font-mono">
                  mcp:&lt;key&gt;
                </Badge>
              </td>
              <td className="text-quiet">
                특정 원격 MCP (예: <DocInlineCode>mcp:cloudflare</DocInlineCode>)
              </td>
              <td className="text-quiet whitespace-nowrap">MCP 연결 시 활성</td>
              <td className="text-quiet whitespace-nowrap">MCP 연결 시 활성</td>
            </tr>
          </tbody>
        </Table>

        <DocCalloutLine tone="success" icon="check-circle">
          에이전트 연결을 422로 차단하지 않고 <DocInlineCode>활성 N / M</DocInlineCode>과
          누락 토큰 사유를 투명하게 표시해요. 나중에 필요한 MCP나 도구가 붙으면 자동으로
          활성 전환돼요.
        </DocCalloutLine>
      </section>

      <section id="sec-frontmatter" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>3. SKILL.md YAML 프런트매터 예시</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          매 턴 프롬프트에는 <DocInlineCode>description</DocInlineCode> 한 줄만 선로드되고,
          본문과 <DocInlineCode>references/</DocInlineCode> 파일은 에이전트가 필요할 때만
          온디맨드로 읽어요.
        </p>
        <DocCodeBlock
          header="SKILL.md"
          code={frontmatterSample}
          copyMessage="SKILL.md 예시를 복사했어요."
        />
      </section>

      <section id="sec-publish" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>4. 스냅샷 publish API / CLI</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          로컬·Git에서 수정과 리뷰가 끝나면 로컬 에이전트(MCP)나 CI에서 아래 엔드포인트로
          버전 스냅샷을 발행해요.
        </p>
        <DocCodeBlock
          header="CI / CLI publish"
          code={publishCmd}
          copyMessage="publish 명령 예시를 복사했어요."
        />
      </section>
    </div>
  );
}

function BuildAppDoc() {
  return (
    <div className="flex flex-col gap-10">
      <section id="sec-tiers" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>1. Tier 1 무인증 vs Tier 2 OAuth 2.0 PKCE</DocSectionHeading>
        <Table size="m" layout="fixed">
          <thead>
            <tr>
              <th scope="col" className="w-[150px]">구분</th>
              <th scope="col">Tier 1 · 무인증</th>
              <th scope="col">Tier 2 · OAuth 2.0 PKCE</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="font-medium text-normal">적합한 앱</td>
              <td className="text-quiet">정적 문서 · 대시보드 · 공용 계산 도구</td>
              <td className="text-quiet">사용자별 권한·데이터가 필요한 사내 업무 앱</td>
            </tr>
            <tr>
              <td className="font-medium text-normal">인증 방식</td>
              <td className="text-quiet">별도 로그인 없음</td>
              <td className="text-quiet">
                <DocInlineCode>postMessage</DocInlineCode> + PKCE S256
              </td>
            </tr>
            <tr>
              <td className="font-medium text-normal">모바일 Safari 호환</td>
              <td className="text-success-on-quiet font-medium">완전 지원</td>
              <td className="text-success-on-quiet font-medium">서드파티 쿠키 무의존</td>
            </tr>
            <tr>
              <td className="font-medium text-normal">스킬 · MCP 추가</td>
              <td className="text-quiet">언제든 같은 패키지에 조합 가능</td>
              <td className="text-quiet">언제든 같은 패키지에 조합 가능</td>
            </tr>
          </tbody>
        </Table>
      </section>

      <section id="sec-pkce-flow" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>2. postMessage · PKCE 브리지 흐름</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          외부 앱은 브라우저에서 인가 코드(<DocInlineCode>code</DocInlineCode>)만 전달받고,
          토큰 교환은 앱 백엔드에서 안전하게 수행해요.
        </p>
        <DocFlowDiagram
          ariaLabel="OAuth 2.0 PKCE postMessage 브리지 흐름"
          steps={[
            { title: "1. iframe 앱 열기", subtitle: "authorize 요청 (PKCE)" },
            { title: "2. Cowork 동의 카드", subtitle: "요청 스코프 1클릭 허용" },
            {
              title: "3. code 전달 · 교환",
              subtitle: "서버 간 토큰 안전 발급",
              accent: "success",
            },
          ]}
        />
      </section>

      <section id="sec-origin-security" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>3. 허용 Origin · 재승인 보안 체크리스트</DocSectionHeading>
        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface text-[13px]">
          <div className="py-3 flex items-start gap-2.5">
            <Icon
              name="check-circle"
              variant="duotone"
              size={16}
              className="text-success-on-quiet shrink-0 mt-0.5"
            />
            <span className="text-normal">
              운영 환경은 반드시 <DocInlineCode>https://</DocInlineCode> 정확한 Origin만
              등록해요.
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
              허용 Origin이나 요청 스코프, 마이크 권한 선언을 넓히면 관리자 보안 재승인이
              자동으로 걸려요.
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
              <DocInlineCode>postMessage</DocInlineCode> 수신 시 항상{" "}
              <DocInlineCode>event.origin</DocInlineCode>을 화이트리스트와 대조하세요.
            </span>
          </div>
        </div>
      </section>

      <section id="sec-compose" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>4. 앱에 스킬 · MCP를 함께 조합하는 방법</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          Cowork의 앱 플러그인은 닫힌 단위가 아니에요. 먼저 앱 화면만 사이드바에 추가해
          운영하다가, 나중에{" "}
          <Link to="/builder/plugins" className="underline text-normal font-medium">
            내 플러그인
          </Link>{" "}
          상세의 <strong className="font-medium text-normal">구성 요소</strong> 탭에서 스킬이나
          원격 MCP를 추가하면 같은 패키지로 에이전트에도 바로 연결할 수 있어요.
        </p>
      </section>
    </div>
  );
}

function BuildMcpDoc() {
  return (
    <div className="flex flex-col gap-10">
      <section id="sec-transport" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>1. 전송 프로토콜 규격</DocSectionHeading>
        <Table size="m" layout="fixed">
          <thead>
            <tr>
              <th scope="col" className="w-[170px]">전송 방식</th>
              <th scope="col">특징</th>
              <th scope="col" className="w-[100px] whitespace-nowrap">권장 여부</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="font-medium text-normal">Streamable HTTP</td>
              <td className="text-quiet">
                단일 HTTPS 엔드포인트로 요청/응답과 스트리밍을 모두 처리해요. 방화벽과 리버스
                프록시 환경에서 안정적이에요.
              </td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="success" variant="filled">
                  권장
                </Badge>
              </td>
            </tr>
            <tr>
              <td className="font-medium text-normal">SSE</td>
              <td className="text-quiet">
                기존 Server-Sent Events 기반 원격 MCP 서버를 호환 연결할 때 사용해요.
              </td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="neutral" variant="filled">
                  호환
                </Badge>
              </td>
            </tr>
          </tbody>
        </Table>
      </section>

      <section id="sec-tool-cache" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>2. listTools() 캐시 · 새로고침 정책</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          별도 주기 크론을 돌리지 않고, 이벤트 기반 집계와 지연(Lazy Stale) 자동 보정으로
          컨텍스트 토큰 추정치를 최신으로 유지해요.
        </p>
        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface text-[13px]">
          <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <span className="font-medium text-normal">등록 · 수정 · 연결 테스트</span>
            <span className="text-quiet">
              <DocInlineCode>listTools()</DocInlineCode> 결과를 즉시 집계해 캐시해요.
            </span>
          </div>
          <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <span className="font-medium text-normal">관리자 수동 새로고침</span>
            <span className="text-quiet">
              <DocInlineCode>POST /api/v1/plugins/:slug/refresh-mcp-tools</DocInlineCode>
            </span>
          </div>
          <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <span className="font-medium text-normal">Lazy Stale 자동 보정</span>
            <span className="text-quiet">
              캐시가 비어 있거나 24시간 이상 지나면 런타임에서 비동기로 갱신해요.
            </span>
          </div>
          <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <span className="font-medium text-normal">Tool Search 자동 전환</span>
            <span className="text-quiet">
              MCP 도구 정의가 컨텍스트 창의 10%를 넘으면 온디맨드 검색 모드로 전환해요.
            </span>
          </div>
        </div>
      </section>

      <section id="sec-permissions" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>3. 에이전트 권한 모드</DocSectionHeading>
        <Table size="m" layout="fixed">
          <thead>
            <tr>
              <th scope="col" className="w-[150px]">모드</th>
              <th scope="col">동작</th>
              <th scope="col" className="w-[90px] whitespace-nowrap">구분</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="font-mono text-[12px] text-normal">read_only</td>
              <td className="text-quiet">읽기 전용 도구만 허용하고 쓰기 호출을 차단해요.</td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="neutral" variant="filled">
                  보수적
                </Badge>
              </td>
            </tr>
            <tr>
              <td className="font-mono text-[12px] text-normal">ask_write</td>
              <td className="text-quiet">쓰기 도구는 대화방 승인 카드를 거쳐 실행해요.</td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="info" variant="filled">
                  권장
                </Badge>
              </td>
            </tr>
            <tr>
              <td className="font-mono text-[12px] text-normal">auto_allow</td>
              <td className="text-quiet">연결된 에이전트가 도구를 즉시 실행하도록 허용해요.</td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="warning" variant="filled">
                  주의
                </Badge>
              </td>
            </tr>
          </tbody>
        </Table>
      </section>
    </div>
  );
}

function ReferenceDoc({ mcpUrl }: { mcpUrl: string }) {
  const endpoints = [
    {
      method: "POST",
      path: mcpUrl,
      desc: "Remote MCP (Streamable HTTP · OAuth 2.1 / Bearer PAT)",
    },
    {
      method: "POST",
      path: "/api/v1/catalog/items/:itemType/:slug/revisions",
      desc: "가이드·스킬·플러그인 스냅샷 publish (CAS 보관)",
    },
    {
      method: "GET",
      path: "/api/v1/catalog/items/:itemType/:slug/revisions",
      desc: "발행된 스냅샷 버전 이력 조회",
    },
    {
      method: "GET",
      path: "/api/v1/catalog/official/status",
      desc: "공식 카탈로그 URL 구독 상태 조회 (토큰 없음)",
    },
    {
      method: "POST",
      path: "/api/v1/catalog/official/sync",
      desc: "공식 카탈로그 수동 동기화",
    },
    {
      method: "GET",
      path: "/api/v1/builder/plugins/:slug/tools",
      desc: "도구 목록 · 입력 스키마 · 기본 파라미터 조회",
    },
    {
      method: "POST",
      path: "/api/v1/builder/plugins/:slug/test",
      desc: "도구 테스트 실행 (내장 기본 슬러그: _cowork)",
    },
    {
      method: "POST",
      path: "/api/v1/builder/plugins/:slug/test-mcp",
      desc: "원격 MCP 연결 테스트 및 listTools() 집계",
    },
    {
      method: "POST",
      path: "/api/v1/plugins/:slug/refresh-mcp-tools",
      desc: "MCP 도구 캐시 수동 새로고침",
    },
    {
      method: "GET",
      path: "/api/v1/plugins/:slug/agents",
      desc: "에이전트별 연결 상태 · requires 활성/미충족 목록 조회",
    },
  ] as const;

  return (
    <div className="flex flex-col gap-10">
      <section id="sec-endpoints" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>1. 전체 HTTP · MCP 엔드포인트</DocSectionHeading>
        <Table size="m" layout="fixed">
          <thead>
            <tr>
              <th scope="col" className="w-[74px] whitespace-nowrap">메서드</th>
              <th scope="col">경로</th>
              <th scope="col" className="w-[260px]">설명</th>
            </tr>
          </thead>
          <tbody>
            {endpoints.map((ep) => (
              <tr key={`${ep.method}-${ep.path}`}>
                <td className="whitespace-nowrap">
                  <Badge
                    size="xs"
                    color={ep.method === "GET" ? "success" : "info"}
                    variant="filled"
                    className="font-mono"
                  >
                    {ep.method}
                  </Badge>
                </td>
                <td className="font-mono text-[12px] text-normal break-all">{ep.path}</td>
                <td className="text-quiet text-[12.5px]">{ep.desc}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </section>

      <section id="sec-official-catalog" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>2. 공식 카탈로그 구독 설정</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          환경 변수 <DocInlineCode>COWORK_OFFICIAL_CATALOG_URL</DocInlineCode>에 공식 카탈로그
          주소 1곳을 지정하면 별도 토큰 없이 구독해요. 비워 두거나 일시적으로 연결할 수 없어도
          서버 부팅에는 영향이 없어요.
        </p>
        <DocCodeBlock
          header=".env"
          code="COWORK_OFFICIAL_CATALOG_URL=https://catalog.example.org/official/index.json"
          copyMessage="환경 변수 예시를 복사했어요."
        />
      </section>
    </div>
  );
}

function OAuthScopesDoc() {
  return (
    <div className="flex flex-col gap-10">
      <section id="sec-scope-list" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>1. 전체 OAuth 스코프 표</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          Cowork OAuth 2.1 브라우저 로그인, 앱 PKCE SSO, CI 개인 액세스 토큰(PAT)에서
          사용하는 전체 권한 목록이에요.
        </p>

        <Table size="m" layout="fixed">
          <thead>
            <tr>
              <th scope="col" className="w-[185px]">스코프</th>
              <th scope="col" className="w-[195px]">권한 이름</th>
              <th scope="col">설명</th>
            </tr>
          </thead>
          <tbody>
            {OAUTH_SCOPE_LIST.map((scope) => (
              <tr key={scope.scope}>
                <td className="font-mono text-[12px] text-normal whitespace-nowrap">
                  {scope.scope}
                </td>
                <td className="font-medium text-normal text-[12.5px]">{scope.label}</td>
                <td className="text-quiet text-[12.5px]">{scope.description}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </section>

      <section id="sec-auth-notes" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>2. 최소 권한 · 보안 원칙</DocSectionHeading>
        <DocCalloutLine tone="info" icon="shield-lock">
          원문 비밀키(<DocInlineCode>ghp_*</DocInlineCode>, API 키 등)는 MCP 텍스트 응답으로
          LLM 컨텍스트에 노출하지 않아요. 외부 서비스 호출은 플러그인 서버 대행 또는 OS 키체인
          로그인으로 처리해 주세요.
        </DocCalloutLine>
      </section>
    </div>
  );
}
