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
 * `local-agents`를 제외한 빌더 가이드 문서 본문을 오픈 캔버스 규약으로 렌더링합니다.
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
    case "git-tokens":
      return <GitTokensDoc />;
    case "git-sources":
      return <GitSourcesDoc origin={cleanOrigin} />;
    case "build-skills":
      return <BuildSkillsDoc />;
    case "build-app":
      return <BuildAppDoc />;
    case "build-mcp":
      return <BuildMcpDoc />;
    case "secret-safety":
      return <SecretSafetyDoc />;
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
          Fellow는 <strong className="font-semibold text-normal">Git 저장소를 단 하나의 원본</strong>
          으로 삼아요. 팀이 Git에 플러그인과 스킬을 올리면, 코워크 안(웹·사내 앱)과 코워크
          밖(로컬 코딩 에이전트)이 같은 내용을 자동으로 함께 써요.
        </p>

        <DocFlowDiagram
          ariaLabel="Git 저장소에서 Fellow와 로컬 에이전트로 이어지는 구조도"
          steps={[
            {
              title: "Git 저장소 (원본)",
              subtitle: "GitHub · GitLab · Gitea · 공개 URL",
              accent: "info",
            },
            {
              title: "Fellow 워크스페이스",
              subtitle: "자동 동기화 · 비밀키 차단 · 승인",
            },
            {
              title: "웹 · 로컬 에이전트",
              subtitle: "사내 앱 UI · 스킬 · Remote MCP",
              accent: "success",
            },
          ]}
        />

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
          플러그인 1개 안에 아래 세 가지 구성 요소를 필요한 만큼 자유롭게 담을 수 있어요.
          저장소 1개에 플러그인 1개를 두는 게 기본이고,{" "}
          <DocInlineCode>.fellow-plugin/marketplace.json</DocInlineCode>을 쓰면 한 저장소에 여러
          플러그인을 함께 묶을 수도 있어요.
        </p>

        <Table size="m" layout="fixed">
          <thead>
            <tr>
              <th scope="col" className="w-[140px]">구성 요소</th>
              <th scope="col" className="w-[76px] whitespace-nowrap">개수</th>
              <th scope="col">역할과 기준 파일</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="font-medium text-normal whitespace-nowrap">앱 화면 (UI)</td>
              <td className="font-mono text-[12px] text-quiet whitespace-nowrap">0~1</td>
              <td className="text-quiet">
                워크스페이스 사이드바에 여는 웹 화면이에요.{" "}
                <DocInlineCode>.fellow-plugin/plugin.json</DocInlineCode>에{" "}
                <DocInlineCode>launchUrl</DocInlineCode>(또는{" "}
                <DocInlineCode>app.launchUrl</DocInlineCode>)과 OAuth SSO 설정을 적어요.
              </td>
            </tr>
            <tr>
              <td className="font-medium text-normal whitespace-nowrap">스킬 폴더</td>
              <td className="font-mono text-[12px] text-quiet whitespace-nowrap">0~N</td>
              <td className="text-quiet">
                <DocInlineCode>.agents/skills/&lt;slug&gt;/SKILL.md</DocInlineCode> 규격의
                업무 지침·참고 문서예요. <DocInlineCode>requires</DocInlineCode> 역량에 따라
                자동으로 켜져요.
              </td>
            </tr>
            <tr>
              <td className="font-medium text-normal whitespace-nowrap">원격 MCP</td>
              <td className="font-mono text-[12px] text-quiet whitespace-nowrap">0~N</td>
              <td className="text-quiet">
                <DocInlineCode>.mcp.json</DocInlineCode>에 적는{" "}
                <DocInlineCode>http</DocInlineCode> / <DocInlineCode>sse</DocInlineCode>{" "}
                도구 서버예요. (로컬 <DocInlineCode>stdio</DocInlineCode>는 안내만 띄우고 건너뛰어요.)
              </td>
            </tr>
          </tbody>
        </Table>
      </section>

      <section id="sec-git-first-flow" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>3. 처음 만드는 분을 위한 4단계 순서</DocSectionHeading>
        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface">
          {[
            {
              section: "git-tokens" as const,
              icon: "key" as const,
              title: "1단계 · 읽기 전용 토큰 만들기",
              desc: "GitHub · GitLab · Gitea에서 수정 권한 없는 읽기 전용 토큰을 발급받아요. (공개 저장소는 생략 가능)",
            },
            {
              section: "git-sources" as const,
              icon: "git-branch" as const,
              title: "2단계 · /builder/sources에서 연결 · 활성화",
              desc: "연결 테스트를 통과하고 규격 파일이 감지된 후보 저장소만 클릭해서 켜요.",
            },
            {
              section: "build-skills" as const,
              icon: "code" as const,
              title: "3단계 · 가장 쉬운 규격 파일 작성하기",
              desc: "복사해서 쓸 수 있는 .fellow-plugin/plugin.json · marketplace.json · 로고 · SKILL.md 예시를 모았어요.",
            },
            {
              section: "secret-safety" as const,
              icon: "shield-lock" as const,
              title: "4단계 · 민감정보 실수 방지 체크리스트",
              desc: "절대 커밋하면 안 되는 파일 목록과 자동 비밀키 차단 진단 확인법을 익혀요.",
            },
          ].map((item) => (
            <Link
              key={item.section}
              to="/builder/docs/local-agents"
              search={{ section: item.section }}
              className="py-4 flex items-center justify-between gap-4 group"
            >
              <div className="flex items-start gap-3 min-w-0">
                <Icon
                  name={item.icon}
                  variant="duotone"
                  size={18}
                  className="text-normal shrink-0 mt-0.5"
                />
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-normal group-hover:underline m-0">
                    {item.title}
                  </p>
                  <p className="text-[13px] text-quiet m-0 mt-0.5 leading-[1.55]">{item.desc}</p>
                </div>
              </div>
              <Icon name="chevron-right" size={16} className="text-quiet shrink-0" />
            </Link>
          ))}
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
              desc: "ontology_pinned_summary 와 fellow_check_drift 호출이 정상 응답하는지 확인해요.",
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
            "현재 프로젝트 폴더의 규칙·스킬이 최신인지 fellow_check_drift로 점검해 줘.",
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
          지정하고(예: <DocInlineCode>fellow-acme</DocInlineCode>,{" "}
          <DocInlineCode>fellow-studio</DocInlineCode>), 각 프로젝트 루트{" "}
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
          로컬 연결과 Git 저장소 동기화 중 자주 겪는 오류와 해결 방법을 쉽게 정리했어요.
        </p>

        <Table size="m" layout="fixed">
          <thead>
            <tr>
              <th scope="col" className="w-[175px]">증상</th>
              <th scope="col" className="w-[215px]">원인</th>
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
              <td className="font-medium text-normal">401 / 403 오류 · Git 동기화 실패</td>
              <td className="text-quiet">
                로컬 세션 만료, 또는 Git 읽기 전용 토큰 만료·권한 부족
              </td>
              <td className="text-quiet">
                로컬 에이전트는 재로그인하고, Git 연결은{" "}
                <Link to="/builder/sources" className="underline text-normal font-medium">
                  /builder/sources
                </Link>
                에서 읽기 전용 토큰을 새로 입력해 <strong className="font-medium text-normal">연결 테스트</strong>를 눌러 보세요.
              </td>
            </tr>
            <tr>
              <td className="font-medium text-normal">후보 목록에 저장소가 안 떠요</td>
              <td className="text-quiet">기본 브랜치에 `.fellow-plugin/*` 매니페스트가 아직 없음</td>
              <td className="text-quiet">
                <DocInlineCode>.fellow-plugin/plugin.json</DocInlineCode> 또는{" "}
                <DocInlineCode>.fellow-plugin/marketplace.json</DocInlineCode>을 푸시한 뒤 다시
                스캔하세요. (<DocInlineCode>.claude-plugin/</DocInlineCode>이나 bare 스킬 폴더만으로는
                후보에 뜨지 않아요.)
              </td>
            </tr>
            <tr>
              <td className="font-medium text-normal">비밀키 경고로 스킬이 막혔어요</td>
              <td className="text-quiet">파일 본문이나 헤더에서 API 키·PAT 패턴이 감지됨</td>
              <td className="text-quiet">
                <DocInlineCode>/builder/plugins/$slug</DocInlineCode>의{" "}
                <strong className="font-medium text-normal">진단 · 경고</strong> 탭에서 막힌
                파일 경로를 확인하고, 비밀값을 지운 뒤 키를 재발급하세요.
              </td>
            </tr>
            <tr>
              <td className="font-medium text-normal">stdio 서버가 무시됐다고 나와요</td>
              <td className="text-quiet">
                내 PC 전용 명령(<DocInlineCode>command</DocInlineCode>)은 원격 서버에서 실행 불가
              </td>
              <td className="text-quiet">
                정상 안내(<DocInlineCode>info</DocInlineCode>)예요. 공용으로 쓸 도구라면{" "}
                <DocInlineCode>http</DocInlineCode> / <DocInlineCode>sse</DocInlineCode> 주소로
                바꿔 올려 주세요.
              </td>
            </tr>
            <tr>
              <td className="font-medium text-normal">스킬이 비활성(미충족)으로 표시돼요</td>
              <td className="text-quiet">
                스킬 <DocInlineCode>requires</DocInlineCode> 역량을 현재 에이전트가 보유하지 않음
              </td>
              <td className="text-quiet">
                플러그인 연결 자체는 정상이에요. 필요한 도구·원격 MCP를 에이전트에 추가하면
                자동으로 활성 전환돼요.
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
              <DocInlineCode>.env</DocInlineCode>와 <DocInlineCode>.mcp.json</DocInlineCode>이
              들어 있고 실제 비밀키가 저장소에 커밋되지 않았나요?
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
              에서 <DocInlineCode>_fellow</DocInlineCode> 기본 도구가 정상 응답하나요?
            </span>
          </div>
        </div>
      </section>

      <section id="sec-ask-helper" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>3. 빌더 도우미에 바로 묻기</DocSectionHeading>
        <DocCalloutLine tone="info" icon="bot">
          점검표로 해결되지 않으면 좌측 다이렉트 메시지의{" "}
          <strong className="font-semibold text-normal">빌더 도우미</strong>에게 오류 문구와 사용
          중인 도구(GitHub · GitLab · Gitea / Claude Code · Codex · Antigravity)를 함께 붙여
          넣어 주세요.
        </DocCalloutLine>
      </section>
    </div>
  );
}

function GitTokensDoc() {
  return (
    <div className="flex flex-col gap-10">
      <section id="sec-why-readonly" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>1. 왜 읽기 전용 · 다중 토큰을 쓰나요?</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          Fellow는 여러분의 코드를 수정하거나 삭제하지 않아요. 딱{" "}
          <strong className="font-semibold text-normal">파일을 읽는 권한</strong>만 있는 토큰을
          쓰면, 만약의 사고가 나도 저장소가 안전하게 지켜져요.
        </p>
        <DocCalloutLine tone="info" icon="key">
          <strong className="font-semibold text-normal">다중 토큰(1:N) 지원:</strong> 개인
          계정 저장소와 회사 조직 저장소를 따로 쓰거나, 저장소마다 토큰을 나누고 싶을 때{" "}
          <Link to="/builder/sources" className="underline text-normal font-medium">
            /builder/sources
          </Link>
          에 원하는 만큼 여러 개를 연결할 수 있어요.
        </DocCalloutLine>
        <DocCalloutLine tone="success" icon="check-circle">
          누구나 열 수 있는 <strong className="font-semibold text-normal">공개 저장소</strong>는
          토큰을 만들 필요가 없어요.{" "}
          <Link
            to="/builder/docs/local-agents"
            search={{ section: "git-sources" }}
            className="underline text-normal font-medium"
          >
            2. 소스 연결 · 저장소 활성화
          </Link>
          에서 공개 URL 1줄만 바로 넣으면 돼요.
        </DocCalloutLine>
      </section>

      <section id="sec-github-token" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>2. GitHub 읽기 전용 토큰 (Fine-grained PAT)</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          기존 Classic 토큰보다 훨씬 안전한 <strong className="font-medium text-normal">Fine-grained token</strong>을
          추천해요. 아래 순서대로 1분이면 만들 수 있어요.
        </p>
        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface text-[13.5px]">
          {[
            { n: "1", text: "GitHub 우측 상단 프로필 → Settings → 좌측 맨 아래 Developer settings 클릭" },
            { n: "2", text: "Personal access tokens → Fine-grained tokens → Generate new token 클릭" },
            { n: "3", text: "이름(예: fellow-readonly)을 적고 만료일(예: 90일)을 골라요." },
            { n: "4", text: "Repository access에서 Only select repositories를 골라 필요한 저장소만 체크해요." },
            {
              n: "5",
              text: (
                <>
                  Permissions → Repository permissions → <DocInlineCode>Contents</DocInlineCode>를{" "}
                  <Badge size="xs" color="success" variant="filled">
                    Read-only
                  </Badge>{" "}
                  로 선택해요. (나머지는 건드리지 않아도 돼요!)
                </>
              ),
            },
            { n: "6", text: "Generate token을 누르고 화면에 1번만 보이는 토큰을 복사해 /builder/sources에 넣어요." },
          ].map((item) => (
            <div key={item.n} className="py-3 flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-surface-lowered text-normal text-[12px] font-semibold inline-flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                {item.n}
              </span>
              <span className="text-normal leading-[1.6]">{item.text}</span>
            </div>
          ))}
        </div>
      </section>

      <section id="sec-gitlab-token" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>3. GitLab 읽기 전용 토큰 (Project / Group Access Token)</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          클라우드(<DocInlineCode>gitlab.com</DocInlineCode>)와 회사 내부 설치형(셀프호스트)
          GitLab 모두 똑같이 만들 수 있어요.
        </p>
        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface text-[13.5px]">
          {[
            { n: "1", text: "대상 프로젝트 또는 그룹 → Settings → Access tokens → Add new token 클릭" },
            { n: "2", text: "이름(예: fellow-readonly), 만료일, Role은 Reporter로 선택해요." },
            {
              n: "3",
              text: (
                <>
                  Select scopes에서{" "}
                  <DocInlineCode>read_repository</DocInlineCode> 하나만 체크해요.
                </>
              ),
            },
            { n: "4", text: "생성된 토큰을 복사해요. 셀프호스트라면 서버 주소(예: https://git.example.org)도 함께 준비해요." },
          ].map((item) => (
            <div key={item.n} className="py-3 flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-surface-lowered text-normal text-[12px] font-semibold inline-flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                {item.n}
              </span>
              <span className="text-normal leading-[1.6]">{item.text}</span>
            </div>
          ))}
        </div>
      </section>

      <section id="sec-gitea-token" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>4. Gitea 읽기 전용 토큰 (Access Token)</DocSectionHeading>
        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface text-[13.5px]">
          {[
            { n: "1", text: "Gitea 우측 상단 프로필 → Settings → Applications 클릭" },
            { n: "2", text: "Manage Access Tokens에서 이름(예: fellow-readonly)을 적고 Select permissions 펼치기" },
            {
              n: "3",
              text: (
                <>
                  <DocInlineCode>repository</DocInlineCode> 항목을{" "}
                  <Badge size="xs" color="success" variant="filled">
                    Read
                  </Badge>{" "}
                  (<DocInlineCode>read:repository</DocInlineCode>)로만 선택해요.
                </>
              ),
            },
            { n: "4", text: "Generate Token을 누르고 나온 토큰과 Gitea 서버 주소를 /builder/sources에 입력해요." },
          ].map((item) => (
            <div key={item.n} className="py-3 flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-surface-lowered text-normal text-[12px] font-semibold inline-flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                {item.n}
              </span>
              <span className="text-normal leading-[1.6]">{item.text}</span>
            </div>
          ))}
        </div>

        <DocCalloutLine tone="warning" icon="warning">
          발급한 토큰은 저장 직후 암호화되어 화면에 다시 보이지 않아요. 나중에 서버 주소(Base
          URL)를 바꿀 때는 보안을 위해 새 토큰을 함께 입력해야 해요.
        </DocCalloutLine>
      </section>
    </div>
  );
}

function GitSourcesDoc({ origin }: { origin: string }) {
  const indexSample = JSON.stringify(
    {
      name: "my-org-public-index",
      plugins: [
        {
          slug: "writing-helper",
          name: "문서 작성 도우미",
          repoUrl: "https://github.com/my-org/writing-helper.git",
        },
        {
          slug: "qa-checklist",
          name: "배포 점검표",
          repoUrl: "https://github.com/my-org/qa-checklist.git",
        },
      ],
    },
    null,
    2,
  );

  return (
    <div className="flex flex-col gap-10">
      <section id="sec-connect-steps" className="flex flex-col gap-4 scroll-mt-8">
        <DocSectionHeading>1. 연결 테스트 → 후보 저장소 활성화</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          관리자(<DocInlineCode>apps.approve</DocInlineCode>) 권한이 있으면{" "}
          <Link to="/builder/sources" className="underline text-normal font-medium">
            소스 연결 (/builder/sources)
          </Link>{" "}
          화면에서 아래 순서대로 클릭만 하면 끝나요.
        </p>

        <DocFlowDiagram
          ariaLabel="연결 테스트 후 후보 저장소를 클릭해 활성화하는 3단계 흐름"
          steps={[
            { title: "1. 연결 테스트", subtitle: "호스팅 · 주소 · 토큰 확인" },
            {
              title: "2. 후보 저장소 감지",
              subtitle: "규격 파일 있는 저장소만 표시",
              accent: "info",
            },
            {
              title: "3. 클릭 활성화",
              subtitle: "선택한 저장소만 최초 동기화",
              accent: "success",
            },
          ]}
        />

        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface text-[13.5px]">
          <div className="py-3 flex flex-col gap-0.5">
            <p className="font-semibold text-normal m-0">연결 테스트 먼저 눌러 보기</p>
            <p className="text-[13px] text-quiet m-0 leading-[1.6]">
              저장하기 전에 주소 오타나 토큰 권한 실수를 바로 잡아 줘요. 사내 내부망 Git
              서버라면 <strong className="font-medium text-normal">사설망 허용</strong> 스위치를
              먼저 켜세요.
            </p>
          </div>
          <div className="py-3 flex flex-col gap-0.5">
            <p className="font-semibold text-normal m-0">원하는 저장소만 골라 활성화</p>
            <p className="text-[13px] text-quiet m-0 leading-[1.6]">
              테스트·연습용 저장소가 실수로 섞이지 않도록,{" "}
              <DocInlineCode>.fellow-plugin/plugin.json</DocInlineCode> 또는{" "}
              <DocInlineCode>.fellow-plugin/marketplace.json</DocInlineCode>이 들어 있는 저장소만{" "}
              <strong className="font-medium text-normal">후보 목록</strong>에 보여 주고 관리자가
              직접 클릭해서 켠 저장소만 가져와요.
            </p>
          </div>
        </div>
      </section>

      <section id="sec-three-sync" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>2. 3단 동기화 방식 (무설정 자동 폴링 기본)</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          어려운 네트워크 설정 없이도 잘 돌아가도록 3가지 동기화 방법을 함께 준비했어요.
        </p>

        <Table size="m" layout="fixed">
          <thead>
            <tr>
              <th scope="col" className="w-[155px]">방식</th>
              <th scope="col" className="w-[90px] whitespace-nowrap">설정 난이도</th>
              <th scope="col">설명</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="font-medium text-normal">5분 자동 폴링</td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="success" variant="filled">
                  기본 · 무료
                </Badge>
              </td>
              <td className="text-quiet">
                별도 설정 없이 300초(5분)마다 새 커밋이 있는지 확인해 자동 반영해요. 방화벽
                내부 서버에서도 문제없어요.
              </td>
            </tr>
            <tr>
              <td className="font-medium text-normal">Git 웹훅</td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="info" variant="filled">
                  선택
                </Badge>
              </td>
              <td className="text-quiet">
                푸시 직후 1초 만에 반영하고 싶을 때만 호스팅 웹훅 설정에 발급된{" "}
                <DocInlineCode>Webhook URL</DocInlineCode>과{" "}
                <DocInlineCode>Secret</DocInlineCode>을 붙여 넣으세요.
              </td>
            </tr>
            <tr>
              <td className="font-medium text-normal">지금 동기화 버튼</td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="neutral" variant="filled">
                  수동
                </Badge>
              </td>
              <td className="text-quiet">
                기다리기 싫을 때 저장소 목록이나{" "}
                <DocInlineCode>/builder/plugins/$slug</DocInlineCode> 화면에서 클릭 한 번으로
                바로 다시 읽어 와요.
              </td>
            </tr>
          </tbody>
        </Table>
      </section>

      <section id="sec-public-url" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>3. 공개 URL 1줄 추가 · 공개 인덱스 레포 구독</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          외부에 공개된 오픈소스 플러그인은 토큰 발급이나 별도 서버 없이{" "}
          <strong className="font-semibold text-normal">주소 1줄</strong>만으로 추가할 수 있어요.
          <DocInlineCode>{`${origin}/plugins`}</DocInlineCode> 상단에서도 같은 버튼을 눌러 바로
          추가할 수 있어요.
        </p>

        <DocCodeBlock
          header="공개 인덱스 저장소 .fellow-plugin/marketplace.json 예시 (선택)"
          code={indexSample}
          copyMessage="공개 인덱스 marketplace.json 예시를 복사했어요."
        />

        <DocCalloutLine tone="info" icon="globe">
          중앙 마켓 서버를 거치지 않고 내 Fellow 서버가 직접 읽어 와요. 인덱스 안의 각 플러그인{" "}
          <DocInlineCode>repoUrl</DocInlineCode>이 화면·MCP·OAuth를 포함하면 관리자 승인 대기(
          <DocInlineCode>pending_install</DocInlineCode>) 상태로 안전하게 들어와요.
        </DocCalloutLine>
      </section>

      <section id="sec-readonly-builder" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>4. 웹 수동 수정 폼이 사라진 이유</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          예전처럼 웹에서도 고치고 Git에서도 고치면 둘의 내용이 달라져 어떤 게 진짜인지 헷갈리게
          돼요. 이제는 역할이 아주 단순해요:
        </p>
        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface text-[13.5px]">
          <div className="py-3 flex items-center justify-between gap-4">
            <span className="font-medium text-normal">내용 · 스킬 · URL · MCP 수정</span>
            <span className="text-quiet text-[13px]">Git 저장소에서만 수정 → 자동 동기화</span>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <span className="font-medium text-normal">설치 · 보안 승인 · 에이전트 연결 · 사이드바</span>
            <span className="text-quiet text-[13px]">Fellow 웹에서 즉시 운영 제어</span>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <span className="font-medium text-normal">진단 · 비밀키 경고 · 원본 바로가기</span>
            <span className="text-quiet text-[13px]">
              <DocInlineCode>/builder/plugins/$slug</DocInlineCode> 읽기 전용 뷰
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}

function BuildSkillsDoc() {
  const coexistenceTree = [
    "my-repo/",
    "  .fellow-plugin/marketplace.json       # Fellow 전용 (1레포 = N플러그인 / 공개 인덱스)",
    "  .claude-plugin/marketplace.json       # Claude Code 전용",
    "  .agents/plugins/marketplace.json      # Codex · Antigravity 마켓플레이스",
    "  plugins/",
    "    my-plugin/",
    "      .fellow-plugin/plugin.json        # Fellow 공식 진입점 (필수)",
    "      .claude-plugin/plugin.json        # Claude Code 전용",
    "      .codex-plugin/plugin.json         # Codex 전용",
    "      plugin.json                       # 공용 메타",
    "      assets/logo.svg                   # 공용 로고 (PNG/SVG 상대 경로)",
    "      skills/my-skill/SKILL.md          # 공용 스킬 폴더",
    "      .mcp.json                         # 공용 원격 MCP (선택)",
  ].join("\n");

  const skillOnlySample = [
    "---",
    "name: my-skill",
    "description: 우리 팀 문서 작성 기준을 알려 주는 스킬이에요.",
    "version: 0.1.0",
    "metadata:",
    "  fellow:",
    "    requires:",
    "      - none",
    "---",
    "",
    "# 문서 작성 도우미",
    "",
    "- 한 문장에 하나의 정보만 짧게 써요.",
    "- 어려운 영문 약어는 처음 나올 때 쉽게 풀어 써요.",
  ].join("\n");

  const pluginJsonSample = JSON.stringify(
    {
      slug: "my-plugin",
      title: "내 플러그인",
      version: "0.1.0",
      category: "dev",
      logo: "./assets/logo.svg",
      skills: "./skills",
      description: "우리 팀 기본 업무 플러그인",
      homepage: "https://github.com/my-org/my-plugin",
    },
    null,
    2,
  );

  const marketplaceJsonSample = JSON.stringify(
    {
      name: "team-marketplace",
      plugins: [
        {
          name: "writing-helper",
          source: "./plugins/writing-helper",
          description: "문서 작성 도우미 스킬",
        },
        {
          name: "qa-checklist",
          source: "./plugins/qa-checklist",
          description: "배포 전 점검 체크리스트",
        },
      ],
    },
    null,
    2,
  );

  return (
    <div className="flex flex-col gap-10">
      <section id="sec-coexistence" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>1. 4개 도구 공존 폴더 트리</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          Fellow는 <DocInlineCode>.fellow-plugin/plugin.json</DocInlineCode>과{" "}
          <DocInlineCode>.fellow-plugin/marketplace.json</DocInlineCode>만 공식 진입점으로
          인식해요. Claude Code · Codex · Antigravity 설정 폴더와 나란히 두고{" "}
          <DocInlineCode>skills/</DocInlineCode>, <DocInlineCode>.mcp.json</DocInlineCode>,{" "}
          <DocInlineCode>assets/logo.*</DocInlineCode>는 한 벌만 공유하면 돼요.
        </p>
        <DocCodeBlock
          header="권장 공존 디렉토리 구조"
          code={coexistenceTree}
          copyMessage="공존 폴더 트리를 복사했어요."
        />
        <DocCalloutLine tone="warning" icon="warning">
          <DocInlineCode>.claude-plugin/</DocInlineCode>이나 스킬 폴더만 있는 저장소는 후보
          목록에 뜨지 않고, 수동·공개 동기화 시{" "}
          <DocInlineCode>NO_FELLOW_PLUGIN_MANIFEST</DocInlineCode> 진단을 남겨요.
        </DocCalloutLine>
      </section>

      <section id="sec-fellow-plugin-json" className="flex flex-col gap-4 scroll-mt-8">
        <DocSectionHeading>2. .fellow-plugin/plugin.json · marketplace.json</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          단일 플러그인 저장소라면 <DocInlineCode>.fellow-plugin/plugin.json</DocInlineCode>{" "}
          하나를, 여러 플러그인을 묶거나 공개 인덱스를 운영한다면{" "}
          <DocInlineCode>.fellow-plugin/marketplace.json</DocInlineCode>을 두세요.
        </p>

        <DocCodeBlock
          header=".fellow-plugin/plugin.json (1레포 = 1플러그인)"
          code={pluginJsonSample}
          copyMessage="plugin.json 예시를 복사했어요."
        />

        <DocCodeBlock
          header=".fellow-plugin/marketplace.json (1레포 = N플러그인)"
          code={marketplaceJsonSample}
          copyMessage="marketplace.json 예시를 복사했어요."
        />

        <DocCalloutLine tone="warning" icon="warning">
          <DocInlineCode>source</DocInlineCode>와 <DocInlineCode>logo</DocInlineCode> 경로에는
          저장소 바깥으로 나가는 <DocInlineCode>..</DocInlineCode> 표기를 쓸 수 없어요. 반드시
          저장소 안의 상대 경로만 적어 주세요.
        </DocCalloutLine>
      </section>

      <section id="sec-logo-handling" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>3. 로고 자동 감지 · SVG 안전 변환</DocSectionHeading>
        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface text-[13.5px]">
          <div className="py-3 flex flex-col gap-0.5">
            <p className="font-semibold text-normal m-0">자동 감지 또는 상대 경로 지정</p>
            <p className="text-[13px] text-quiet m-0 leading-[1.6]">
              <DocInlineCode>logo</DocInlineCode>를 생략하면{" "}
              <DocInlineCode>.fellow-plugin/logo.png</DocInlineCode>(또는{" "}
              <DocInlineCode>svg · webp · jpg · jpeg · gif</DocInlineCode>)를 자동으로 찾아요.{" "}
              <DocInlineCode>&quot;./assets/logo.png&quot;</DocInlineCode>나{" "}
              <DocInlineCode>&quot;./assets/logo.svg&quot;</DocInlineCode>처럼 상대 경로를 적으면
              비공개·공개 저장소 모두 Fellow 미디어 저장소에 안전하게 복사해요.
            </p>
          </div>
          <div className="py-3 flex flex-col gap-0.5">
            <p className="font-semibold text-normal m-0">SVG → PNG 안전 래스터화 · 중복 방지</p>
            <p className="text-[13px] text-quiet m-0 leading-[1.6]">
              SVG 로고는 XSS를 원천 차단하기 위해 서버에서{" "}
              <DocInlineCode>sharp</DocInlineCode>로 256×256 PNG로 변환해 저장하고, 최대 4MB
              제한과 심볼릭 링크 탈출 가드를 적용해요. SHA-256 해시가 같으면 기존 파일을 그대로
              재사용해요.
            </p>
          </div>
          <div className="py-3 flex flex-col gap-0.5">
            <p className="font-semibold text-normal m-0">로고가 없을 때 중립 아이콘 표시</p>
            <p className="text-[13px] text-quiet m-0 leading-[1.6]">
              로고 파일이 없거나 읽기에 실패하면(<DocInlineCode>warning</DocInlineCode> 진단만
              남기고 동기화는 계속) 라이트·다크 테마에 맞는 중립 토큰 타일과 기본 아이콘을
              표시해요.
            </p>
          </div>
        </div>
      </section>

      <section id="sec-requires-tokens" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>4. SKILL.md · 영문 requires 토큰 표</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          <DocInlineCode>skills</DocInlineCode> 필드를 생략하면 플러그인 루트 아래{" "}
          <DocInlineCode>skills/*/SKILL.md</DocInlineCode>와{" "}
          <DocInlineCode>.agents/skills/*/SKILL.md</DocInlineCode>를 자동으로 읽어요. 각 스킬은{" "}
          <DocInlineCode>requires</DocInlineCode> 역량에 따라 자동으로 켜져요.
        </p>

        <DocCodeBlock
          header="skills/my-skill/SKILL.md"
          code={skillOnlySample}
          copyMessage="SKILL.md 예시를 복사했어요."
        />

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
                특정 원격 MCP (예: <DocInlineCode>mcp:docs</DocInlineCode>)
              </td>
              <td className="text-quiet whitespace-nowrap">MCP 연결 시 활성</td>
              <td className="text-quiet whitespace-nowrap">MCP 연결 시 활성</td>
            </tr>
          </tbody>
        </Table>
      </section>
    </div>
  );
}

function BuildAppDoc() {
  const fellowJsonSample = JSON.stringify(
    {
      slug: "team-board",
      title: "팀 보드",
      category: "collab",
      logo: "./assets/logo.png",
      app: {
        launchUrl: "https://board.example.org/app",
        adminUrl: "https://board.example.org/admin",
        authMode: "oauth",
        allowedOrigins: ["https://board.example.org"],
        requestedScopes: ["identity:read", "org:read"],
        browserPermissions: [],
      },
    },
    null,
    2,
  );

  return (
    <div className="flex flex-col gap-10">
      <section id="sec-fellow-json" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>1. .fellow-plugin/plugin.json app 블록 예시</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          스킬·MCP만 있는 플러그인에는 필요 없어요. 사이드바에 띄울{" "}
          <strong className="font-medium text-normal">외부 웹 화면</strong>이나{" "}
          <strong className="font-medium text-normal">OAuth 로그인</strong> 설정을 덧붙일 때만{" "}
          <DocInlineCode>.fellow-plugin/plugin.json</DocInlineCode>의 최상위 또는{" "}
          <DocInlineCode>app</DocInlineCode> 블록에 적어 주세요.
        </p>
        <DocCodeBlock
          header=".fellow-plugin/plugin.json"
          code={fellowJsonSample}
          copyMessage="plugin.json 예시를 복사했어요."
        />
      </section>

      <section id="sec-tiers" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>2. Tier 1 무인증 vs Tier 2 OAuth 2.0 PKCE</DocSectionHeading>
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
              <td className="text-quiet">
                <DocInlineCode>authMode: &quot;none&quot;</DocInlineCode>
              </td>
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
              <td className="text-quiet">같은 저장소에 함께 두면 자동 결합</td>
              <td className="text-quiet">같은 저장소에 함께 두면 자동 결합</td>
            </tr>
          </tbody>
        </Table>
      </section>

      <section id="sec-pkce-flow" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>3. postMessage · PKCE 브리지 흐름</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          외부 앱은 브라우저에서 인가 코드(<DocInlineCode>code</DocInlineCode>)만 전달받고,
          토큰 교환은 앱 백엔드에서 안전하게 수행해요.
        </p>
        <DocFlowDiagram
          ariaLabel="OAuth 2.0 PKCE postMessage 브리지 흐름"
          steps={[
            { title: "1. iframe 앱 열기", subtitle: "authorize 요청 (PKCE)" },
            { title: "2. Fellow 동의 카드", subtitle: "요청 스코프 1클릭 허용" },
            {
              title: "3. code 전달 · 교환",
              subtitle: "서버 간 토큰 안전 발급",
              accent: "success",
            },
          ]}
        />
      </section>

      <section id="sec-reapproval" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>4. URL · 권한 변경 시 보안 재승인</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          누군가 실수로 다른 사이트 주소나 더 큰 권한을 푸시해도, 관리자가 다시 확인하기 전까지는
          기존에 쓰던 화면이 안전하게 유지돼요.
        </p>
        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface text-[13px]">
          <div className="py-3 flex items-start gap-2.5">
            <Icon
              name="shield-lock"
              variant="duotone"
              size={16}
              className="text-warning-on-quiet shrink-0 mt-0.5"
            />
            <span className="text-normal">
              <DocInlineCode>launchUrl</DocInlineCode>이나 <DocInlineCode>mcpUrl</DocInlineCode>
              의 <strong className="font-semibold">경로(path)만</strong> 바뀌어도{" "}
              <DocInlineCode>pending_reapproval</DocInlineCode> 재승인 대기로 전환돼요.
            </span>
          </div>
          <div className="py-3 flex items-start gap-2.5">
            <Icon
              name="shield-lock"
              variant="duotone"
              size={16}
              className="text-warning-on-quiet shrink-0 mt-0.5"
            />
            <span className="text-normal">
              <DocInlineCode>adminUrl</DocInlineCode> Origin 변경,{" "}
              <DocInlineCode>allowedOrigins</DocInlineCode> ·{" "}
              <DocInlineCode>requestedScopes</DocInlineCode> ·{" "}
              <DocInlineCode>browserPermissions</DocInlineCode> 추가,{" "}
              <DocInlineCode>authMode</DocInlineCode> 승격(none → oauth)도 재승인 대상이에요.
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
              반면 <DocInlineCode>SKILL.md</DocInlineCode>나 참고 문서 수정은 비밀키만 없다면
              재승인 없이 자동으로 반영돼요.
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}

function BuildMcpDoc() {
  const mcpJsonSample = JSON.stringify(
    {
      mcpServers: {
        "team-docs": {
          type: "http",
          url: "https://mcp.example.org/docs/mcp",
        },
        "legacy-events": {
          type: "sse",
          url: "https://mcp.example.org/events/sse",
        },
        "local-only": {
          command: "npx",
          args: ["-y", "@example/local-mcp"],
        },
      },
    },
    null,
    2,
  );

  return (
    <div className="flex flex-col gap-10">
      <section id="sec-mcp-json" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>1. .mcp.json 최소 예시</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          저장소 루트의 <DocInlineCode>.mcp.json</DocInlineCode>에 원격 도구 서버 주소를 적어
          두면 동기화 때 자동으로 등록돼요.
        </p>
        <DocCodeBlock
          header=".mcp.json"
          code={mcpJsonSample}
          copyMessage=".mcp.json 예시를 복사했어요."
        />
        <DocCalloutLine tone="info" icon="info">
          <strong className="font-semibold text-normal">stdio 항목은 자동 무시(안내):</strong>{" "}
          예시의 <DocInlineCode>local-only</DocInlineCode>처럼 내 PC에서 명령을 직접 실행하는{" "}
          <DocInlineCode>stdio</DocInlineCode> 항목이 섞여 있어도 동기화가 실패하지 않아요.
          Fellow 진단 탭에 <DocInlineCode>info</DocInlineCode> 안내로만 표시하고 안전하게 건너뛰어요.
        </DocCalloutLine>
      </section>

      <section id="sec-transport" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>2. 전송 프로토콜 규격</DocSectionHeading>
        <Table size="m" layout="fixed">
          <thead>
            <tr>
              <th scope="col" className="w-[170px]">전송 방식</th>
              <th scope="col">특징</th>
              <th scope="col" className="w-[100px] whitespace-nowrap">지원 여부</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="font-medium text-normal">Streamable HTTP (http)</td>
              <td className="text-quiet">
                단일 HTTPS 엔드포인트로 요청/응답과 스트리밍을 처리해요. 방화벽과 리버스 프록시
                환경에서 안정적이에요.
              </td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="success" variant="filled">
                  권장
                </Badge>
              </td>
            </tr>
            <tr>
              <td className="font-medium text-normal">SSE (sse)</td>
              <td className="text-quiet">
                기존 Server-Sent Events 기반 원격 MCP 서버를 호환 연결할 때 사용해요.
              </td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="neutral" variant="filled">
                  호환
                </Badge>
              </td>
            </tr>
            <tr>
              <td className="font-medium text-normal">로컬 실행 (stdio)</td>
              <td className="text-quiet">
                내 PC 전용 프로세스라 원격 Fellow 서버에서는 실행하지 않고 진단 안내로만 표시해요.
              </td>
              <td className="whitespace-nowrap">
                <Badge size="xs" color="warning" variant="filled">
                  무시 · 안내
                </Badge>
              </td>
            </tr>
          </tbody>
        </Table>
      </section>

      <section id="sec-tool-cache" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>3. listTools() 캐시 · 새로고침 정책</DocSectionHeading>
        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface text-[13px]">
          <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <span className="font-medium text-normal">동기화 · 연결 테스트</span>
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
        <DocSectionHeading>4. 에이전트 권한 모드</DocSectionHeading>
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

function SecretSafetyDoc() {
  const gitignoreSample = [
    "# 환경 변수 · 비밀키 파일",
    ".env",
    ".env.*",
    "*.pem",
    "*.key",
    "secrets/",
    "",
    "# 로컬 에이전트 연결 · 임시 스킬 링크",
    ".mcp.json",
    ".claude/skills/",
    ".cursor/skills/",
    ".codex/skills/",
  ].join("\n");

  return (
    <div className="flex flex-col gap-10">
      <section id="sec-never-commit" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>1. 절대 Git에 올리면 안 되는 것</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          한 번 Git에 올라간 글자는 나중에 파일을 지워도 커밋 기록에 남아요. 푸시하기 전에 아래
          항목이 섞여 있지 않은지 꼭 눈으로 확인해요.
        </p>

        <Table size="m" layout="fixed">
          <thead>
            <tr>
              <th scope="col" className="w-[190px]">금지 항목</th>
              <th scope="col">예시</th>
              <th scope="col" className="w-[180px]">대신 둘 곳</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="font-medium text-normal">환경 변수 파일</td>
              <td className="font-mono text-[12px] text-quiet">.env, .env.local</td>
              <td className="text-quiet">배포 서버 환경 변수</td>
            </tr>
            <tr>
              <td className="font-medium text-normal">Git 토큰 (PAT)</td>
              <td className="font-mono text-[12px] text-quiet">ghp_*, glpat-*</td>
              <td className="text-quiet">/builder/sources 암호화 저장</td>
            </tr>
            <tr>
              <td className="font-medium text-normal">API · 클라우드 키</td>
              <td className="font-mono text-[12px] text-quiet">sk-*, AKIA*, *.json 키</td>
              <td className="text-quiet">서버 시크릿 저장소</td>
            </tr>
            <tr>
              <td className="font-medium text-normal">비밀번호 · 개인키</td>
              <td className="font-mono text-[12px] text-quiet">DB 암호, *.pem, id_rsa</td>
              <td className="text-quiet">OS 키체인 · 비밀번호 관리자</td>
            </tr>
            <tr>
              <td className="font-medium text-normal">고객 · 직원 개인정보</td>
              <td className="text-quiet">실제 전화번호 · 주민번호 · 이메일</td>
              <td className="text-quiet">가짜 예시(example.org) 사용</td>
            </tr>
          </tbody>
        </Table>
      </section>

      <section id="sec-gitignore" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>2. 복사해서 쓰는 .gitignore 예시</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          프로젝트 맨 위 폴더의 <DocInlineCode>.gitignore</DocInlineCode> 파일에 아래 내용을
          넣어 두면 실수로 커밋하는 일을 대부분 막아 줘요.
        </p>
        <DocCodeBlock
          header=".gitignore"
          code={gitignoreSample}
          copyMessage=".gitignore 예시를 복사했어요."
        />
        <DocCalloutLine tone="info" icon="info">
          팀과 공용 원격 MCP 주소를 나누기 위해 <DocInlineCode>.mcp.json</DocInlineCode>을
          커밋하는 경우에는, 안에 비밀 헤더나 토큰 문자열이 전혀 없는지 꼭 먼저 확인해 주세요.
        </DocCalloutLine>
      </section>

      <section id="sec-auto-block" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>3. Fellow 자동 비밀키 감지 · 진단 확인</DocSectionHeading>
        <div className="divide-y divide-[var(--hkui-sys-color-surface-border)]/70 border-t border-b border-surface text-[13.5px]">
          <div className="py-3 flex items-start gap-2.5">
            <Icon
              name="shield-lock"
              variant="duotone"
              size={16}
              className="text-success-on-quiet shrink-0 mt-0.5"
            />
            <span className="text-normal">
              동기화할 때 모든 스킬 본문·참고 파일·MCP 헤더를 자동 스캔해 비밀키 패턴이 보이면{" "}
              <strong className="font-semibold">해당 항목 반영을 즉시 차단</strong>해요.
            </span>
          </div>
          <div className="py-3 flex items-start gap-2.5">
            <Icon
              name="lock"
              variant="duotone"
              size={16}
              className="text-success-on-quiet shrink-0 mt-0.5"
            />
            <span className="text-normal">
              비밀키 <strong className="font-semibold">원문은 DB · 로그 · 화면 어디에도 남기지 않아요.</strong>{" "}
              오직 파일 경로와 경고 코드(<DocInlineCode>SECRET_DETECTED</DocInlineCode>)만
              기록해요.
            </span>
          </div>
          <div className="py-3 flex items-start gap-2.5">
            <Icon
              name="search"
              variant="duotone"
              size={16}
              className="text-info-on-quiet shrink-0 mt-0.5"
            />
            <span className="text-normal">
              <Link to="/builder/plugins" className="underline font-medium text-normal">
                내 플러그인
              </Link>
              에서 경고 배지가 붙은 플러그인을 눌러{" "}
              <DocInlineCode>/builder/plugins/$slug</DocInlineCode>의{" "}
              <strong className="font-semibold">진단 · 경고</strong> 탭을 확인하세요.
            </span>
          </div>
        </div>

        <DocCalloutLine tone="warning" icon="warning">
          이미 Git에 올려 버린 키는 파일만 수정해서 지워도 안전하지 않아요. 반드시{" "}
          <strong className="font-semibold text-normal">발급한 서비스에서 즉시 폐기하고 새 키로 교체</strong>
          해 주세요.
        </DocCalloutLine>
      </section>
    </div>
  );
}

function ReferenceDoc({ mcpUrl }: { mcpUrl: string }) {
  const activeEndpoints = [
    {
      method: "POST",
      path: mcpUrl,
      desc: "Remote MCP (Streamable HTTP · OAuth 2.1 / Bearer PAT)",
    },
    {
      method: "GET",
      path: "/api/v1/builder/sources",
      desc: "Git 연결(1:N) + 공개 URL/인덱스 소스 통합 조회 (apps.publish / apps.approve)",
    },
    {
      method: "POST",
      path: "/api/v1/builder/sources/connections/verify",
      desc: "Git 호스팅 주소·읽기 전용 토큰 실시간 검증 (apps.approve)",
    },
    {
      method: "POST",
      path: "/api/v1/builder/sources/connections",
      desc: "다중 Git 연결 생성 + 웹훅 시크릿 1회 발급 (apps.approve)",
    },
    {
      method: "PATCH",
      path: "/api/v1/builder/sources/connections/:id",
      desc: "연결 수정 (Base URL 변경 시 새 토큰 필수)",
    },
    {
      method: "DELETE",
      path: "/api/v1/builder/sources/connections/:id",
      desc: "연결 소프트 삭제 (기존 플러그인은 무중단 경고)",
    },
    {
      method: "POST",
      path: "/api/v1/builder/sources/connections/:id/rotate-webhook",
      desc: "웹훅 시크릿 재발급",
    },
    {
      method: "POST",
      path: "/api/v1/builder/sources/connections/:id/scan",
      desc: "규격 파일 보유 후보 저장소 스캔",
    },
    {
      method: "POST",
      path: "/api/v1/builder/sources/connections/:id/repos",
      desc: "후보 저장소 등록",
    },
    {
      method: "PATCH",
      path: "/api/v1/builder/sources/connections/:id/repos/:repoId",
      desc: "저장소 활성화/비활성화 (활성화 시 즉시 동기화)",
    },
    {
      method: "POST",
      path: "/api/v1/builder/sources/connections/:id/repos/:repoId/sync",
      desc: "개별 저장소 지금 동기화",
    },
    {
      method: "DELETE",
      path: "/api/v1/builder/sources/connections/:id/repos/:repoId",
      desc: "추적 저장소 제거",
    },
    {
      method: "POST",
      path: "/api/v1/builder/sources/public",
      desc: "공개 URL 1줄 추가 또는 공개 인덱스 레포 구독 (무토큰)",
    },
    {
      method: "PATCH",
      path: "/api/v1/builder/sources/public/:slug",
      desc: "공개 소스 설정 수정",
    },
    {
      method: "POST",
      path: "/api/v1/builder/sources/public/:slug/sync",
      desc: "공개 소스 지금 동기화",
    },
    {
      method: "DELETE",
      path: "/api/v1/builder/sources/public/:slug",
      desc: "공개 소스 제거",
    },
    {
      method: "POST",
      path: "/api/v1/webhooks/git/:connectionId",
      desc: "선택형 Git 웹훅 수신 (HMAC-SHA256 / GitLab Token)",
    },
    {
      method: "POST",
      path: "/api/v1/plugins/:slug/sync",
      desc: "개별 플러그인 지금 동기화 (apps.approve)",
    },
    {
      method: "PATCH",
      path: "/api/v1/plugins/:slug/sidebar-default",
      desc: "팀 기본 사이드바 노출·순서 변경 (apps.approve)",
    },
    {
      method: "PUT",
      path: "/api/v1/plugins/sidebar-default/order",
      desc: "팀 기본 사이드바 일괄 순서 저장 (apps.approve)",
    },
    {
      method: "PUT",
      path: "/api/v1/plugins/sidebar-prefs",
      desc: "개인 사이드바 숨김·순서 덮어쓰기 저장",
    },
    {
      method: "DELETE",
      path: "/api/v1/plugins/sidebar-prefs/:slug",
      desc: "개인 사이드바 항목 초기화 (팀 기본값 복귀)",
    },
    {
      method: "DELETE",
      path: "/api/v1/plugins/sidebar-prefs",
      desc: "개인 사이드바 설정 전체 초기화",
    },
    {
      method: "GET",
      path: "/api/v1/builder/plugins/:slug/tools",
      desc: "도구 목록 · 입력 스키마 · 기본 파라미터 조회",
    },
    {
      method: "POST",
      path: "/api/v1/builder/plugins/:slug/test",
      desc: "도구 테스트 실행 (내장 기본 슬러그: _fellow)",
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

  const retiredEndpoints = [
    { method: "POST", path: "/api/v1/apps" },
    { method: "PATCH", path: "/api/v1/apps/:slug" },
    { method: "PATCH", path: "/api/v1/plugins/:slug" },
    { method: "PUT / DELETE", path: "/api/v1/plugins/:slug/skill/file" },
    { method: "POST", path: "/api/v1/catalog/items" },
    { method: "PATCH", path: "/api/v1/catalog/items/:itemType/:slug" },
    { method: "POST", path: "/api/v1/catalog/items/:itemType/:slug/revisions" },
  ] as const;

  const badgeColorFor = (method: string) => {
    if (method === "GET") return "success";
    if (method === "DELETE") return "danger";
    if (method === "PATCH" || method === "PUT") return "warning";
    return "info";
  };

  return (
    <div className="flex flex-col gap-10">
      <section id="sec-endpoints" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>1. 현재 활성 HTTP · MCP · 웹훅 엔드포인트</DocSectionHeading>
        <Table size="m" layout="fixed">
          <thead>
            <tr>
              <th scope="col" className="w-[74px] whitespace-nowrap">메서드</th>
              <th scope="col">경로</th>
              <th scope="col" className="w-[260px]">설명</th>
            </tr>
          </thead>
          <tbody>
            {activeEndpoints.map((ep) => (
              <tr key={`${ep.method}-${ep.path}`}>
                <td className="whitespace-nowrap">
                  <Badge
                    size="xs"
                    color={badgeColorFor(ep.method)}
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

      <section id="sec-retired-endpoints" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>2. 폐지된 수동 쓰기 API (410 Gone)</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          Git 단일 원본(SSoT) 원칙에 따라 아래 수동 생성·수정·스냅샷 업로드 API는 모두{" "}
          <DocInlineCode>410 Gone</DocInlineCode> (<DocInlineCode>PLUGIN_SOURCE_GIT_ONLY</DocInlineCode>)
          을 반환해요. 대신{" "}
          <Link to="/builder/sources" className="underline text-normal font-medium">
            /builder/sources
          </Link>
          에서 Git 저장소를 연결해 주세요.
        </p>
        <Table size="m" layout="fixed">
          <thead>
            <tr>
              <th scope="col" className="w-[115px] whitespace-nowrap">메서드</th>
              <th scope="col">폐지 경로</th>
              <th scope="col" className="w-[120px] whitespace-nowrap">응답</th>
            </tr>
          </thead>
          <tbody>
            {retiredEndpoints.map((ep) => (
              <tr key={`${ep.method}-${ep.path}`}>
                <td className="font-mono text-[12px] text-quiet whitespace-nowrap">{ep.method}</td>
                <td className="font-mono text-[12px] text-quiet break-all line-through">
                  {ep.path}
                </td>
                <td className="whitespace-nowrap">
                  <Badge size="xs" color="neutral" variant="filled" className="font-mono">
                    410 Gone
                  </Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </section>

      <section id="sec-public-index" className="flex flex-col gap-3 scroll-mt-8">
        <DocSectionHeading>3. 공개 URL · 공개 인덱스 레포 구독</DocSectionHeading>
        <p className="text-[14px] leading-[1.65] text-quiet m-0">
          별도 중앙 크롤러 서버나 토큰 없이, 각 Fellow 인스턴스가 공개{" "}
          <DocInlineCode>http(s)</DocInlineCode> Git 저장소를 SSRF 가드 통과 후 직접 읽어 와요.
          저장소 루트의 <DocInlineCode>.fellow-plugin/marketplace.json</DocInlineCode>을{" "}
          <DocInlineCode>source_kind = &quot;index&quot;</DocInlineCode>로 구독할 수 있어요.
          대상 저장소에도 <DocInlineCode>.fellow-plugin/plugin.json</DocInlineCode>이 있어야 해요.
        </p>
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
          Fellow OAuth 2.1 브라우저 로그인, 앱 PKCE SSO, CI 개인 액세스 토큰(PAT)에서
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
          LLM 컨텍스트에 노출하지 않아요. Git 연결에는 읽기 전용 토큰만 쓰고, 외부 서비스 호출은
          플러그인 서버 대행 또는 OS 키체인 로그인으로 처리해 주세요.
        </DocCalloutLine>
      </section>
    </div>
  );
}
