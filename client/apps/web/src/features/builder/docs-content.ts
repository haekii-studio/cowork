export type BuilderDocSectionId =
  | "getting-started"
  | "quickstart"
  | "local-agents"
  | "workspace-isolation"
  | "troubleshooting"
  | "git-tokens"
  | "git-sources"
  | "build-skills"
  | "build-app"
  | "build-mcp"
  | "secret-safety"
  | "reference"
  | "oauth-scopes";

export type BuilderDocSectionParam = BuilderDocSectionId | "build-plugin";

export type BuilderDocGroupId = "start" | "local" | "build" | "ref";

export type LocalAgentToolId = "claude" | "codex" | "antigravity";

export interface BuilderDocTocItem {
  readonly id: string;
  readonly label: string;
}

export interface BuilderDocSectionMeta {
  readonly id: BuilderDocSectionId;
  readonly groupId: BuilderDocGroupId;
  readonly groupLabel: string;
  readonly label: string;
  readonly crumb: string;
  readonly title: string;
  readonly summary: string;
  readonly toc: readonly BuilderDocTocItem[];
}

export interface BuilderDocGroup {
  readonly id: BuilderDocGroupId;
  readonly label: string;
  readonly items: readonly BuilderDocSectionMeta[];
}

export const BUILDER_DOC_SECTIONS: readonly BuilderDocSectionMeta[] = [
  // 시작하기
  {
    id: "getting-started",
    groupId: "start",
    groupLabel: "시작하기",
    label: "소개 · 구조 한눈에 보기",
    crumb: "에이전틱 빌더 소개",
    title: "Cowork 에이전틱 빌더 소개",
    summary:
      "플러그인 원본을 Git 저장소 한곳에서만 관리하면, Cowork가 자동으로 읽어 와 웹과 로컬 에이전트에 함께 연결해 줘요.",
    toc: [
      { id: "sec-two-axes", label: "1. 코워크 안과 밖 2축" },
      { id: "sec-single-package", label: "2. 단일 패키지 플러그인" },
      { id: "sec-git-first-flow", label: "3. Git으로 시작하는 4단계" },
    ],
  },
  {
    id: "quickstart",
    groupId: "start",
    groupLabel: "시작하기",
    label: "3분 빠른 시작",
    crumb: "첫 연결 체크리스트",
    title: "3분 빠른 시작",
    summary:
      "토큰 발급 없이 MCP 주소만 등록하고 브라우저에서 한 번 승인하면 바로 첫 질문을 던질 수 있어요. 새 팀원에게 보낼 안내문도 함께 준비했어요.",
    toc: [
      { id: "sec-checklist", label: "1. 3분 체크리스트" },
      { id: "sec-first-prompt", label: "2. 첫 질문 예시" },
      { id: "sec-invite-guide", label: "3. 팀원 초대 안내문" },
    ],
  },

  // 로컬 에이전트
  {
    id: "local-agents",
    groupId: "local",
    groupLabel: "로컬 에이전트",
    label: "OAuth 2.1 연결하기",
    crumb: "0단계 시각 가이드",
    title: "로컬 에이전트에 Cowork 연결하기",
    summary:
      "별도 토큰 없이 주소 하나를 등록하고 브라우저에서 한 번만 승인하면 끝나요. 막히면 빌더 도우미 DM에서 바로 물어볼 수 있어요.",
    toc: [
      { id: "sec-prepare", label: "1. 연결 준비하기" },
      { id: "sec-connect", label: "2. 도구 연결하기" },
      { id: "sec-isolate", label: "3. 폴더 단위 격리" },
      { id: "sec-verify", label: "4. 확인 · Git 동기화 흐름" },
    ],
  },
  {
    id: "workspace-isolation",
    groupId: "local",
    groupLabel: "로컬 에이전트",
    label: "폴더 단위 격리",
    crumb: "멀티 워크스페이스",
    title: "폴더 단위 멀티 워크스페이스 격리",
    summary:
      "여러 회사나 개인 프로젝트에 동시에 소속돼도 문맥과 설정이 섞이지 않도록 프로젝트 폴더마다 파일과 서버 별칭을 분리해요.",
    toc: [
      { id: "sec-folder-tree", label: "1. 권장 폴더 트리" },
      { id: "sec-file-roles", label: "2. 파일별 역할 · Git 추적" },
      { id: "sec-two-layers", label: "3. 2단 지식 전달 구조" },
      { id: "sec-global-tools", label: "4. 전역 설정 도구 주의" },
    ],
  },
  {
    id: "troubleshooting",
    groupId: "local",
    groupLabel: "로컬 에이전트",
    label: "문제 해결",
    crumb: "연결 · 동기화 진단",
    title: "문제 해결",
    summary:
      "OAuth 브라우저가 열리지 않거나 Git 저장소 동기화·비밀키 차단·스킬 역량 미충족이 생겼을 때 바로 확인할 수 있는 점검표예요.",
    toc: [
      { id: "sec-diagnosis", label: "1. 증상별 진단 표" },
      { id: "sec-verify-cmds", label: "2. 빠른 상태 점검" },
      { id: "sec-ask-helper", label: "3. 빌더 도우미에 묻기" },
    ],
  },

  // Git으로 플러그인 만들기
  {
    id: "git-tokens",
    groupId: "build",
    groupLabel: "플러그인 만들기",
    label: "1. 읽기 전용 토큰 만들기",
    crumb: "Git 호스팅 토큰 발급",
    title: "Git 호스팅별 읽기 전용 토큰 만들기",
    summary:
      "Cowork는 여러분의 Git 저장소를 수정하지 않아요. 딱 '읽기 전용' 권한만 준 토큰을 만들어 안전하게 연결해 볼까요?",
    toc: [
      { id: "sec-why-readonly", label: "1. 왜 읽기 전용 · 다중 토큰인가요?" },
      { id: "sec-github-token", label: "2. GitHub 토큰 만들기" },
      { id: "sec-gitlab-token", label: "3. GitLab 토큰 만들기" },
      { id: "sec-gitea-token", label: "4. Gitea 토큰 만들기" },
    ],
  },
  {
    id: "git-sources",
    groupId: "build",
    groupLabel: "플러그인 만들기",
    label: "2. 소스 연결 · 저장소 활성화",
    crumb: "/builder/sources",
    title: "/builder/sources에서 연결하고 활성화하기",
    summary:
      "호스팅 연결을 테스트하고, 규격 파일이 발견된 저장소만 클릭해 켜세요. 공개 저장소는 토큰 없이 주소 1줄로 바로 추가할 수 있어요.",
    toc: [
      { id: "sec-connect-steps", label: "1. 연결 테스트 → 후보 활성화" },
      { id: "sec-three-sync", label: "2. 3단 동기화 방식" },
      { id: "sec-public-url", label: "3. 공개 URL 1줄 · 인덱스 구독" },
      { id: "sec-readonly-builder", label: "4. 웹 수정 폼이 없는 이유" },
    ],
  },
  {
    id: "build-skills",
    groupId: "build",
    groupLabel: "플러그인 만들기",
    label: "3. .cowork-plugin 규격 · 스킬",
    crumb: ".cowork-plugin/*",
    title: ".cowork-plugin/* 규격 파일과 스킬 작성하기",
    summary:
      "Cowork는 .cowork-plugin/plugin.json과 .cowork-plugin/marketplace.json만 공식 진입점으로 인식해요. 다른 도구 설정 파일과 한 저장소에서 깔끔하게 공존할 수 있어요.",
    toc: [
      { id: "sec-coexistence", label: "1. 4개 도구 공존 폴더 트리" },
      { id: "sec-cowork-plugin-json", label: "2. plugin.json · marketplace.json" },
      { id: "sec-logo-handling", label: "3. 로고 자동 감지 · SVG 변환" },
      { id: "sec-requires-tokens", label: "4. SKILL.md · requires 토큰" },
    ],
  },
  {
    id: "build-app",
    groupId: "build",
    groupLabel: "플러그인 만들기",
    label: "4. 앱 화면 · OAuth SSO",
    crumb: ".cowork-plugin/plugin.json",
    title: "Cowork 전용 화면 · OAuth PKCE SSO",
    summary:
      "외부 웹 화면을 사이드바에 연결하거나 OAuth 로그인을 붙일 때 .cowork-plugin/plugin.json의 최상위 또는 app 블록에 설정을 추가해요.",
    toc: [
      { id: "sec-cowork-json", label: "1. app 블록 최소 예시" },
      { id: "sec-tiers", label: "2. Tier 1 vs Tier 2 비교" },
      { id: "sec-pkce-flow", label: "3. postMessage PKCE 흐름" },
      { id: "sec-reapproval", label: "4. URL · 권한 변경 시 재승인" },
    ],
  },
  {
    id: "build-mcp",
    groupId: "build",
    groupLabel: "플러그인 만들기",
    label: "5. 원격 MCP 커넥터",
    crumb: ".mcp.json · 도구 서버",
    title: "원격 MCP 커넥터 (.mcp.json)",
    summary:
      "저장소 루트의 .mcp.json에 원격 주소를 적어 두면 웹과 로컬 에이전트에 외부 도구를 자동으로 연결해요.",
    toc: [
      { id: "sec-mcp-json", label: "1. .mcp.json 예시 (stdio 안내 포함)" },
      { id: "sec-transport", label: "2. 전송 프로토콜 규격" },
      { id: "sec-tool-cache", label: "3. listTools() 캐시 · 갱신" },
      { id: "sec-permissions", label: "4. 에이전트 권한 모드" },
    ],
  },
  {
    id: "secret-safety",
    groupId: "build",
    groupLabel: "플러그인 만들기",
    label: "6. 민감정보 실수 방지",
    crumb: "비밀키 차단 체크리스트",
    title: "민감정보 실수 방지 체크리스트",
    summary:
      "실수로 비밀번호나 API 키를 Git에 올리지 않도록 미리 막고, 만약 올려도 Cowork가 원문 노출 없이 안전하게 차단하는 방법을 알려 드려요.",
    toc: [
      { id: "sec-never-commit", label: "1. 절대 커밋하면 안 되는 것" },
      { id: "sec-gitignore", label: "2. 복사해서 쓰는 .gitignore 예시" },
      { id: "sec-auto-block", label: "3. 자동 비밀키 감지 · 진단 확인" },
    ],
  },

  // 레퍼런스
  {
    id: "reference",
    groupId: "ref",
    groupLabel: "레퍼런스",
    label: "HTTP · MCP · 웹훅 API",
    crumb: "ADR-0021 엔드포인트",
    title: "HTTP · MCP · 웹훅 엔드포인트",
    summary:
      "Remote MCP 주소, Git 소스 연결·동기화 API, 웹훅, 사이드바 설정 API와 폐지된 수동 쓰기(410 Gone) 엔드포인트를 한곳에 모았어요.",
    toc: [
      { id: "sec-endpoints", label: "1. 현재 활성 엔드포인트 표" },
      { id: "sec-retired-endpoints", label: "2. 폐지된 수동 쓰기 API (410 Gone)" },
      { id: "sec-public-index", label: "3. 공개 URL · 인덱스 레포 규격" },
    ],
  },
  {
    id: "oauth-scopes",
    groupId: "ref",
    groupLabel: "레퍼런스",
    label: "OAuth 스코프 · 권한",
    crumb: "인증 · 접근 범위",
    title: "OAuth 스코프 · 권한",
    summary:
      "OAuth 2.1 브라우저 로그인과 앱 SSO, CI 개인 액세스 토큰(PAT)에서 사용하는 전체 스코프 카탈로그예요.",
    toc: [
      { id: "sec-scope-list", label: "1. 전체 스코프 표" },
      { id: "sec-auth-notes", label: "2. 최소 권한 · 보안 원칙" },
    ],
  },
] as const;

const GROUP_ORDER: ReadonlyArray<{ id: BuilderDocGroupId; label: string }> = [
  { id: "start", label: "시작하기" },
  { id: "local", label: "로컬 에이전트" },
  { id: "build", label: "플러그인 만들기" },
  { id: "ref", label: "레퍼런스" },
];

export const BUILDER_DOC_GROUPS: readonly BuilderDocGroup[] = GROUP_ORDER.map((group) => ({
  id: group.id,
  label: group.label,
  items: BUILDER_DOC_SECTIONS.filter((section) => section.groupId === group.id),
}));

const VALID_DOC_SECTION_IDS = new Set<BuilderDocSectionId>(
  BUILDER_DOC_SECTIONS.map((section) => section.id),
);

/**
 * URL 쿼리(`?section=...`)를 유효한 가이드 섹션 ID로 정규화합니다.
 * 기존 `?section=build-plugin` 링크는 `build-skills`로 자연스럽게 이어 줍니다.
 */
export function normalizeDocSectionId(raw: unknown): BuilderDocSectionId {
  if (typeof raw !== "string") return "local-agents";
  if (raw === "build-plugin") return "build-skills";
  return VALID_DOC_SECTION_IDS.has(raw as BuilderDocSectionId)
    ? (raw as BuilderDocSectionId)
    : "local-agents";
}

export function isKnownDocSectionParam(raw: unknown): boolean {
  return (
    typeof raw === "string" &&
    (raw === "build-plugin" || VALID_DOC_SECTION_IDS.has(raw as BuilderDocSectionId))
  );
}

export function getAdjacentDocSections(sectionId: BuilderDocSectionId): {
  prev: BuilderDocSectionMeta | null;
  next: BuilderDocSectionMeta | null;
} {
  const index = BUILDER_DOC_SECTIONS.findIndex((item) => item.id === sectionId);
  if (index === -1) return { prev: null, next: null };
  return {
    prev: index > 0 ? BUILDER_DOC_SECTIONS[index - 1]! : null,
    next: index < BUILDER_DOC_SECTIONS.length - 1 ? BUILDER_DOC_SECTIONS[index + 1]! : null,
  };
}

/**
 * 멀티 워크스페이스 환경에서 전역 MCP 설정 이름이 충돌하지 않도록 소문자 영숫자·하이픈 별칭으로 정규화합니다.
 */
export function normalizeServerAlias(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return cleaned || "cowork";
}

function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, "");
}

export function getLocalAgentSnippets(
  origin: string,
  serverAlias = "cowork",
): Record<LocalAgentToolId, string> {
  const mcpUrl = `${normalizeOrigin(origin)}/mcp`;
  const alias = normalizeServerAlias(serverAlias);

  return {
    claude: `claude mcp add --transport http ${alias} ${mcpUrl}`,
    codex: `codex mcp add ${alias} ${mcpUrl}`,
    antigravity: JSON.stringify(
      {
        mcpServers: {
          [alias]: {
            serverUrl: mcpUrl,
          },
        },
      },
      null,
      2,
    ),
  };
}

/**
 * 공식 Cowork 플러그인 설치·업데이트 명령과 OAuth 2.1 MCP 연결 스니펫을 함께 반환합니다.
 * 순서는 Claude Code → Codex → Antigravity를 따릅니다.
 */
export function getPluginInstallSnippets(
  origin: string,
  serverAlias = "cowork",
): Record<LocalAgentToolId, string> {
  const mcpUrl = `${normalizeOrigin(origin)}/mcp`;
  const alias = normalizeServerAlias(serverAlias);

  return {
    claude: [
      "# 1. 공식 플러그인 설치 (업데이트: claude plugin marketplace update cowork)",
      "claude plugin marketplace add haekii-studio/cowork",
      "claude plugin install cowork@cowork",
      "",
      "# 2. 워크스페이스 OAuth 2.1 MCP 연결",
      `claude mcp add --transport http ${alias} ${mcpUrl}`,
    ].join("\n"),
    codex: [
      "# 1. 공식 플러그인 설치 (업데이트: codex plugin marketplace update cowork)",
      "codex plugin marketplace add haekii-studio/cowork --ref main",
      "codex plugin add cowork@cowork",
      "",
      "# 2. 워크스페이스 OAuth 2.1 MCP 연결",
      `codex mcp add ${alias} ${mcpUrl}`,
    ].join("\n"),
    antigravity: [
      "// 1. haekii-studio/cowork 저장소의 plugins/cowork 폴더를",
      "//    ~/.gemini/config/plugins/cowork 로 복사하거나 최신 버전으로 갱신",
      "// 2. ~/.gemini/config/plugins/cowork/mcp_config.json (serverUrl 키 사용)",
      JSON.stringify(
        {
          mcpServers: {
            [alias]: {
              serverUrl: mcpUrl,
            },
          },
        },
        null,
        2,
      ),
    ].join("\n"),
  };
}

/**
 * CI · 헤드리스 자동화처럼 브라우저 로그인을 사용할 수 없는 환경용 PAT 연결 스니펫을 반환합니다.
 */
export function getLocalAgentPatSnippets(
  origin: string,
  serverAlias = "cowork",
): Record<LocalAgentToolId, string> {
  const mcpUrl = `${normalizeOrigin(origin)}/mcp`;
  const alias = normalizeServerAlias(serverAlias);
  const tokenEnv =
    alias === "cowork"
      ? "COWORK_TOKEN"
      : `COWORK_TOKEN_${alias.replace(/[^a-z0-9]+/gi, "_").toUpperCase()}`;

  return {
    claude: `claude mcp add --transport http ${alias} ${mcpUrl} \\\n  --header "Authorization: Bearer \${${tokenEnv}}"`,
    codex: `codex mcp add ${alias} ${mcpUrl} \\\n  --bearer-token-env-var ${tokenEnv}`,
    antigravity: JSON.stringify(
      {
        mcpServers: {
          [alias]: {
            serverUrl: mcpUrl,
            headers: {
              Authorization: `Bearer \${${tokenEnv}}`,
            },
          },
        },
      },
      null,
      2,
    ),
  };
}

/**
 * 현재 워크스페이스 주소와 서버 별칭이 자동 반영된 복사형 온보딩 프롬프트를 생성합니다.
 */
export function buildOnboardingPrompt(params: {
  origin: string;
  serverAlias?: string;
}): string {
  const cleanOrigin = normalizeOrigin(params.origin);
  const mcpUrl = `${cleanOrigin}/mcp`;
  const alias = normalizeServerAlias(params.serverAlias ?? "cowork");

  return [
    `공식 Cowork 플러그인(https://github.com/haekii-studio/cowork)을 설치·갱신하고, ${mcpUrl} 를 내 Cowork MCP(${alias})로 연결해 줘.`,
    "",
    "터미널 명령어를 나한테 시키지 말고 아래 원칙으로 네가 직접 설정해:",
    "1. 현재 도구에 맞춰 공식 플러그인(`cowork`)을 설치하거나 최신으로 업데이트해:",
    "   - Claude Code: `claude plugin marketplace add haekii-studio/cowork` 후 `claude plugin install cowork@cowork`",
    "   - Codex: `codex plugin marketplace add haekii-studio/cowork --ref main` 후 `codex plugin add cowork@cowork`",
    "   - Antigravity: `~/.gemini/config/plugins/cowork`에 `plugins/cowork` 최신본 동기화 및 `mcp_config.json`의 `serverUrl` 키 사용",
    `2. 헤더나 토큰 없이 주소(\`${mcpUrl}\`)만 등록해. (첫 연결 시 브라우저 로그인 OAuth 2.1로 자동 인증)`,
    "3. 다른 워크스페이스와 문맥이 섞이지 않게 **현재 프로젝트 폴더 안에만** 프로젝트 파일(`.agents/`, `AGENTS.md`)을 격리해서 관리해.",
    "4. `.gitignore`에 `.mcp.json`과 도구별 임시 스킬 링크 경로(`.claude/skills/`, `.cursor/skills/`, `.codex/skills/`)를 추가하고 토큰 원문은 파일이나 답변에 남기지 마.",
    "5. 브라우저 동의 창에서 연결 허용이 끝나면 `ontology_pinned_summary`로 연결을 확인하고, 필요 시 `cowork_check_drift`로 규칙·스킬 동기화를 점검해 줘.",
  ].join("\n");
}

/**
 * 새로 초대받은 팀원에게 메신저로 바로 전달할 수 있는 첫 3분 시작 안내문을 생성합니다.
 */
export function buildTeamInviteGuide(params: {
  origin: string;
  workspaceName: string;
  serverAlias?: string;
}): string {
  const cleanOrigin = normalizeOrigin(params.origin);
  const mcpUrl = `${cleanOrigin}/mcp`;
  const alias = normalizeServerAlias(params.serverAlias ?? "cowork");
  const name = params.workspaceName.trim() || "Cowork";

  return [
    `[${name}] 처음 시작 3분 안내`,
    "",
    "1. 초대 링크 수락 및 로그인",
    `- 받은 초대 링크에서 이름과 비밀번호를 정해 ${cleanOrigin} 에 로그인해 주세요.`,
    "- 로그인 직후 좌측 다이렉트 메시지에 온 **시스템 도우미** 환영 메시지를 확인하면 준비 끝이에요.",
    "",
    "2. 내 로컬 에이전트에 Cowork 연결 (Claude Code · Codex · Antigravity)",
    "- 토큰 발급이나 터미널 입력은 필요 없어요. 쓰는 에이전트 채팅창에 아래 문단을 그대로 붙여 넣어 주세요:",
    `  "https://github.com/haekii-studio/cowork 공식 cowork 플러그인을 설치·업데이트하고, ${mcpUrl} 를 ${alias} MCP로 OAuth 2.1 방식(토큰·헤더 없음, Antigravity는 serverUrl 키)으로 연결해 줘. 끝나면 ontology_pinned_summary로 확인해 줘."`,
    "",
    "3. 브라우저 로그인 1회 승인",
    "- 처음 연결할 때 열리는 브라우저 동의 화면에서 [허용]을 한 번만 눌러 주세요.",
    "",
    "4. 첫 질문 해보기",
    `- 에이전트나 웹의 @시스템 도우미에게 "우리 팀 지식베이스 핵심 항목 요약해 줘"라고 물어보세요.`,
    `- 자세한 화면 가이드는 ${cleanOrigin}/builder/docs/local-agents 에서 볼 수 있어요.`,
  ].join("\n");
}

export function buildDocMarkdown(
  sectionId: BuilderDocSectionParam,
  origin: string,
  serverAlias = "cowork",
): string {
  const normalizedId = normalizeDocSectionId(sectionId);
  const cleanOrigin = normalizeOrigin(origin);
  const mcpUrl = `${cleanOrigin}/mcp`;
  const alias = normalizeServerAlias(serverAlias);
  const installSnippets = getPluginInstallSnippets(cleanOrigin, alias);
  const prompt = buildOnboardingPrompt({ origin: cleanOrigin, serverAlias: alias });
  const inviteGuide = buildTeamInviteGuide({
    origin: cleanOrigin,
    workspaceName: "Cowork",
    serverAlias: alias,
  });

  switch (normalizedId) {
    case "getting-started":
      return [
        "# Cowork 에이전틱 빌더 소개",
        "",
        "Cowork는 **Git 저장소를 플러그인의 단 하나의 원본**으로 사용해요.",
        "웹 화면에 손으로 복사·붙여넣기 하지 않고, Git 저장소에 파일을 올리면 Cowork가 자동으로 읽어 와요.",
        "",
        "## 1. Cowork 2축",
        "- **코워크 안**: 채널·DM 협업과 사내 앱, 연결된 플러그인의 스킬·MCP를 활용하는 웹 에이전트.",
        "- **코워크 밖**: Claude Code · Codex · Antigravity 등 로컬 에이전트가 팀 규칙·스킬·지식베이스를 함께 쓰는 환경.",
        "",
        "## 2. 단일 패키지 플러그인",
        "하나의 플러그인 안에 아래 3가지를 원하는 만큼 조합할 수 있어요.",
        "- **앱 화면 (0~1개)**: 워크스페이스 사이드바에서 여는 웹 화면 (`.cowork-plugin/plugin.json`의 `launchUrl` 또는 `app.launchUrl`).",
        "- **스킬 (0~N개 폴더)**: `.cowork-plugin/plugin.json`이 가리키는 `skills/*/SKILL.md` · `.agents/skills/*/SKILL.md`와 참고 문서.",
        "- **원격 MCP (0~N개)**: `.mcp.json`의 Streamable HTTP / SSE 도구 서버.",
        "",
        "## 3. Git으로 시작하는 4단계",
        "1. Git 호스팅에서 **읽기 전용 토큰** 만들기 (공개 저장소는 토큰 생략 가능)",
        "2. **`/builder/sources`**에서 연결 테스트 → `.cowork-plugin/*` 감지 후보 저장소 클릭 활성화",
        "3. 저장소에 **`.cowork-plugin/plugin.json`** (또는 `.cowork-plugin/marketplace.json`) 추가하기",
        "4. **민감정보 실수 방지 체크리스트** 확인 후 푸시 — 5분 안에 자동 반영돼요.",
      ].join("\n");

    case "quickstart":
      return [
        "# 3분 빠른 시작",
        "",
        `현재 워크스페이스 Remote MCP 주소: \`${mcpUrl}\``,
        "",
        "## 1. 3분 체크리스트",
        "- [ ] 초대 링크 수락 및 웹 로그인 확인",
        "- [ ] 아래 온보딩 프롬프트를 로컬 에이전트에 붙여 넣기",
        "- [ ] 처음 열리는 브라우저 OAuth 2.1 동의 화면에서 [허용] 클릭",
        "- [ ] `ontology_pinned_summary` 또는 첫 질문으로 응답 확인",
        "",
        "## 2. 첫 질문 예시",
        '- "우리 팀 지식베이스 핵심 항목 요약해 줘"',
        '- "현재 프로젝트에 적용되는 가이드와 스킬이 최신인지 확인해 줘 (`cowork_check_drift`)"',
        "",
        "## 3. 팀원 초대 안내문",
        "```text",
        inviteGuide,
        "```",
      ].join("\n");

    case "local-agents":
      return [
        "# 로컬 에이전트에 Cowork 연결하기 (0단계 시각 가이드)",
        "",
        `현재 워크스페이스 MCP 주소: \`${mcpUrl}\``,
        "",
        "## 1단계. 연결 준비하기 (OAuth 2.1)",
        "- 별도 토큰(PAT)이나 환경 변수를 만들 필요가 없어요.",
        "- 주소만 등록하면 첫 연결 때 열리는 브라우저 로그인 창에서 바로 승인됩니다.",
        "- CI · 헤드리스 자동화 환경만 내 계정 > 보안 · 연결 · 토큰에서 PAT를 발급해 사용하세요.",
        "",
        "## 2단계. 도구 연결하기",
        "### 복사형 온보딩 프롬프트 (권장)",
        "```text",
        prompt,
        "```",
        "",
        "### Claude Code",
        "```bash",
        installSnippets.claude,
        "```",
        "",
        "### Codex",
        "```bash",
        installSnippets.codex,
        "```",
        "",
        "### Antigravity",
        "```jsonc",
        installSnippets.antigravity,
        "```",
        "",
        "## 3단계. 폴더 단위 격리",
        "- `.mcp.json`: 워크스페이스별 MCP 연결 (`.gitignore` 제외)",
        "- `AGENTS.md`: 프로젝트 규칙 라우팅 표와 불변 원칙 (Git 포함)",
        "- `.agents/skills/`: 단일 원본 스킬 폴더 (Git 포함)",
        "- `.agents/context.lock.json`: 동기화 버전·해시 기준선 (Git 포함)",
        "",
        "## 4단계. 연결 확인 · Git 동기화 흐름",
        "- `cowork_check_drift` 호출로 `up_to_date` 상태를 확인해요.",
        "- 새 플러그인이나 스킬 수정은 **Git 저장소에 푸시**하면 끝나요.",
        `- \`${cleanOrigin}/builder/sources\`에서 연결한 저장소는 5분마다 자동 폴링(웹훅·\`지금 동기화\` 지원)돼요.`,
      ].join("\n");

    case "workspace-isolation":
      return [
        "# 폴더 단위 멀티 워크스페이스 격리",
        "",
        "여러 회사나 개인 프로젝트에 동시에 소속돼도 문맥과 설정이 섞이지 않도록 프로젝트 폴더마다 파일과 서버 별칭을 분리해요.",
        "",
        "## 1. 권장 폴더 트리",
        "```text",
        "workspace-root/",
        "  company-a/",
        "    .mcp.json                 # cowork-acme (.gitignore 제외)",
        "    AGENTS.md                 # 회사 A 규칙 라우팅 표",
        "    .agents/",
        "      skills/                 # 단일 원본 스킬 폴더",
        "      context.lock.json       # 동기화 버전·해시 기준선",
        "    .claude/skills/           # 로컬 심링크 (.gitignore 제외)",
        "  company-b/",
        "    .mcp.json                 # cowork-studio (.gitignore 제외)",
        "    AGENTS.md",
        "    .agents/skills/",
        "```",
        "",
        "## 2. 2단 지식 전달 구조",
        "- **1층 (로컬 파일, 상시 준수)**: 코딩 규칙과 자주 쓰는 스킬을 프로젝트 폴더에 내려받아 매 턴 빠짐없이 적용해요.",
        "- **2층 (Remote MCP, 필요할 때)**: 사내 지식베이스, 다른 플러그인 스킬, 실시간 도구는 필요할 때 검색·호출해요.",
        "",
        "## 3. 전역 설정 도구 주의",
        "- 전역 MCP 설정만 지원하는 도구는 워크스페이스별 서버 별칭(예: `cowork-acme`, `cowork-studio`)을 나누고, 루트 `AGENTS.md`에 어떤 별칭을 쓸지 적어 주세요.",
      ].join("\n");

    case "troubleshooting":
      return [
        "# 문제 해결",
        "",
        "| 증상 | 원인 | 해결 방법 |",
        "| --- | --- | --- |",
        "| OAuth 브라우저 창이 열리지 않아요 | 헤드리스/원격 터미널이거나 기본 브라우저가 설정되지 않음 | 터미널에 출력된 인증 URL을 직접 열거나, CI 환경이면 PAT(`Authorization: Bearer`)로 연결하세요. |",
        "| 401 / 403 토큰 만료 · 권한 부족 | 세션이 만료됐거나 Git 읽기 전용 토큰이 만료·폐기됨 | 로컬 MCP는 재인증하고, Git 연결은 `/builder/sources`에서 새 읽기 전용 토큰으로 교체해 연결 테스트하세요. |",
        "| 저장소 스캔에 내 저장소가 안 떠요 | `.cowork-plugin/*` 매니페스트가 아직 없음 | `.cowork-plugin/plugin.json` 또는 `.cowork-plugin/marketplace.json`을 기본 브랜치에 올린 뒤 다시 스캔하세요. (`.claude-plugin/`이나 bare 스킬 폴더만으로는 후보에 뜨지 않아요.) |",
        "| 스킬이 비밀키 경고로 차단됐어요 | 파일 안에 API 키·PAT 같은 민감 문자열이 감지됨 | `/builder/plugins/$slug`의 진단 경고에서 파일 경로를 확인해 비밀값을 지우고, 노출된 키는 즉시 재발급하세요. |",
        "| `stdio` MCP 서버가 무시됐다고 떠요 | 원격 서버(Cowork)에서는 내 PC 전용 명령(`stdio`)을 실행할 수 없음 | 정상 안내예요. 공용으로 쓸 도구는 `http` 또는 `sse` 주소로 등록하세요. |",
        "| 스킬이 비활성(미충족)으로 나와요 | 스킬 `requires` 역량을 에이전트가 보유하지 않음 | 해당 역량을 제공하는 도구·원격 MCP를 연결하면 자동으로 활성 전환돼요. |",
        "",
        "해결되지 않으면 좌측 다이렉트 메시지의 **빌더 도우미**에게 오류 문구를 붙여 넣어 바로 물어보세요.",
      ].join("\n");

    case "git-tokens":
      return [
        "# Git 호스팅별 읽기 전용 토큰 만들기",
        "",
        "Cowork는 저장소 내용을 **읽기만** 해요. 수정·삭제 권한은 절대 주지 마세요.",
        "개인 계정 저장소와 회사 조직 저장소를 함께 쓰려면 토큰을 여러 개(1:N) 만들어 각각 연결할 수 있어요.",
        "",
        "## 1. GitHub (Fine-grained PAT)",
        "1. GitHub 우측 상단 프로필 → **Settings** → 좌측 맨 아래 **Developer settings**",
        "2. **Personal access tokens** → **Fine-grained tokens** → **Generate new token**",
        "3. 이름(예: `cowork-readonly`)과 만료일(예: 90일) 선택",
        "4. **Repository access**에서 연결할 저장소만 선택 (전체 선택 대신 필요한 저장소만 권장)",
        "5. **Permissions → Repository permissions → Contents**를 **`Read-only`**로 설정",
        "6. **Generate token**을 누르고 화면에 1번만 나오는 토큰을 복사해 `/builder/sources`에 붙여 넣기",
        "",
        "## 2. GitLab (Project / Group Access Token)",
        "1. 대상 프로젝트 또는 그룹 → **Settings** → **Access tokens** → **Add new token**",
        "2. 이름(예: `cowork-readonly`), 만료일, Role은 **`Reporter`** 선택",
        "3. Scopes에서 **`read_repository`** 하나만 체크",
        "4. 생성된 토큰을 복사해 `/builder/sources`에 붙여 넣기 (셀프호스트 GitLab은 서버 주소 함께 입력)",
        "",
        "## 3. Gitea (Access Token)",
        "1. Gitea 우측 상단 프로필 → **Settings** → **Applications**",
        "2. **Manage Access Tokens**에서 토큰 이름(예: `cowork-readonly`) 입력",
        "3. 권한에서 **`repository` → `Read`** (`read:repository`)만 선택",
        "4. **Generate Token**을 눌러 나온 토큰을 복사해 `/builder/sources`에 붙여 넣기",
        "",
        "> 참고: 토큰 원문은 저장 직후 암호화되어 다시 볼 수 없어요. Base URL(서버 주소)을 바꿀 때는 보안을 위해 새 토큰을 함께 입력해야 해요.",
      ].join("\n");

    case "git-sources":
      return [
        "# /builder/sources에서 연결하고 활성화하기",
        "",
        `이동 경로: \`${cleanOrigin}/builder/sources\` (관리자 \`apps.approve\` 권한이 연결·활성화를 수행해요)`,
        "",
        "## 1. 연결 테스트 → 후보 저장소 활성화",
        "1. **Git 호스팅 연결 추가**에서 호스팅(GitHub · GitLab · Gitea), 연결 이름, 서버 주소, 읽기 전용 토큰을 넣어요.",
        "2. 사내 내부망 서버라면 **사설망 허용** 스위치를 켜고 **연결 테스트**를 눌러 초록색 통과를 확인해요.",
        "3. 저장하면 **`.cowork-plugin/plugin.json`** 또는 **`.cowork-plugin/marketplace.json`**이 들어 있는 저장소만 **후보 목록**에 자동으로 떠요.",
        "4. 쓰고 싶은 저장소 옆의 **활성화** 버튼을 클릭하면 첫 동기화가 바로 시작돼요.",
        "",
        "## 2. 3단 동기화 방식",
        "- **1단계 · 자동 폴링 (무설정 기본)**: 별도 설정 없이 **5분(300초)**마다 새 커밋이 있는지 가볍게 확인해 자동 반영해요. 방화벽 내부 환경에서도 잘 돌아가요.",
        "- **2단계 · 웹훅 (선택)**: 푸시 즉시 반영하고 싶을 때만 호스팅 웹훅 설정에 발급된 `Webhook URL`과 `Secret`을 붙여 넣으세요.",
        "- **3단계 · 지금 동기화 버튼**: 급할 때 연결·저장소·공개 소스·개별 플러그인 화면에서 한 번 눌러 바로 가져와요.",
        "",
        "## 3. 공개 URL 1줄 · 공개 인덱스 레포 구독 (토큰 없음)",
        "- `.cowork-plugin/*` 매니페스트를 가진 **공개 Git 저장소**는 토큰 없이 저장소 주소(`https://...git`) 1줄만 입력해 바로 추가할 수 있어요.",
        "- 여러 공개 플러그인 목록을 담은 **`.cowork-plugin/marketplace.json`** 저장소를 **공개 인덱스**로 구독하면 목록을 한 번에 받아 와요.",
        "",
        "## 4. 웹 수동 수정 폼이 없는 이유",
        "- 웹에서도 고치고 Git에서도 고치면 둘이 서로 달라져 사고가 나기 쉬워요.",
        "- 이제 **원본 수정은 Git**, **설치·승인·사이드바·에이전트 연결·진단은 Cowork 웹**으로 깔끔하게 역할을 나눴어요.",
      ].join("\n");

    case "build-skills":
      return [
        "# .cowork-plugin/* 규격 파일과 스킬 작성하기",
        "",
        "Cowork는 **`.cowork-plugin/plugin.json`**(단일 플러그인)과 **`.cowork-plugin/marketplace.json`**(1레포 = N플러그인 / 공개 인덱스)만 공식 진입점으로 인식해요.",
        "",
        "## 1. 4개 도구 공존 폴더 트리",
        "```text",
        "my-repo/",
        "  .cowork-plugin/marketplace.json       # Cowork 전용 (1레포 = N플러그인 / 공개 인덱스)",
        "  .claude-plugin/marketplace.json       # Claude Code 전용",
        "  .agents/plugins/marketplace.json      # Codex · Antigravity 마켓플레이스",
        "  plugins/",
        "    my-plugin/",
        "      .cowork-plugin/plugin.json        # Cowork 공식 진입점 (필수)",
        "      .claude-plugin/plugin.json        # Claude Code 전용",
        "      .codex-plugin/plugin.json         # Codex 전용",
        "      plugin.json                       # 공용 메타",
        "      assets/logo.svg                   # 공용 로고 (PNG/SVG 상대 경로)",
        "      skills/my-skill/SKILL.md          # 공용 스킬 폴더",
        "      .mcp.json                         # 공용 원격 MCP (선택)",
        "```",
        "",
        "## 2. `.cowork-plugin/plugin.json` (단일 플러그인)",
        "```json",
        JSON.stringify(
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
        ),
        "```",
        "",
        "## 3. `.cowork-plugin/marketplace.json` (1레포 = N플러그인)",
        "```json",
        JSON.stringify(
          {
            name: "team-marketplace",
            plugins: [
              { name: "writing-helper", source: "./plugins/writing-helper", description: "문서 작성 스킬" },
              { name: "qa-checklist", source: "./plugins/qa-checklist", description: "배포 전 점검표" },
            ],
          },
          null,
          2,
        ),
        "```",
        "",
        "## 4. 로고 자동 감지 · SVG 안전 변환",
        "- `logo`를 비워 두면 `.cowork-plugin/logo.{png,svg,webp,jpg,jpeg,gif}`를 자동으로 찾아요.",
        "- `./assets/logo.png` 또는 `./assets/logo.svg`처럼 저장소 안 상대 경로를 적으면 비공개/공개 저장소 모두 Cowork 미디어로 가져와요(최대 4MB, 경로·심볼릭 링크 탈출 차단).",
        "- SVG 로고는 서버에서 `sharp`로 **256×256 PNG**로 안전하게 변환하고 SHA-256 해시로 중복 저장을 막아요. 로고가 없으면 라이트·다크 중립 아이콘 타일이 표시돼요.",
        "",
        "## 5. `SKILL.md` 예시 · 영문 requires 토큰 표",
        "```markdown",
        "---",
        "name: my-skill",
        "description: 우리 팀 문서 작성 기준을 알려 주는 스킬이에요.",
        "version: 0.1.0",
        "metadata:",
        "  cowork:",
        "    requires:",
        "      - none",
        "---",
        "```",
        "",
        "| 토큰 | 의미 | 웹 에이전트 | 로컬 에이전트 |",
        "| --- | --- | --- | --- |",
        "| `none` | 추가 도구 불필요 (순수 지식 · 설계 · 리뷰) | 즉시 활성 | 즉시 활성 |",
        "| `filesystem` | 저장소 파일 읽기 · 쓰기 | 도구 연결 시 활성 | 즉시 활성 |",
        "| `shell` | 터미널 명령 · 테스트 실행 | 샌드박스 연결 시 활성 | 즉시 활성 |",
        "| `git` | 브랜치 · 커밋 · 태그 작업 | 도구 연결 시 활성 | 즉시 활성 |",
        "| `bin:<cli>` | 특정 CLI 바이너리 (예: `bin:gh`) | 미충족 사유 표시 | 설치 시 활성 |",
        "| `mcp:<key>` | 특정 원격 MCP (예: `mcp:docs`) | 해당 MCP 연결 시 활성 | 해당 MCP 연결 시 활성 |",
      ].join("\n");

    case "build-app":
      return [
        "# Cowork 전용 화면 · OAuth PKCE SSO (`.cowork-plugin/plugin.json`)",
        "",
        "스킬이나 MCP만 쓸 때는 앱 설정을 비워 둬도 괜찮아요.",
        "사이드바에 **웹 화면(`launchUrl`)**을 띄우거나 **로그인(OAuth PKCE)**, 권한 스코프를 붙일 때 `.cowork-plugin/plugin.json`의 최상위 또는 `app` 블록에 적어 주세요.",
        "",
        "## 1. 최소 예시 (`.cowork-plugin/plugin.json` 중 `app` 블록)",
        "```json",
        JSON.stringify(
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
        ),
        "```",
        "",
        "## 2. Tier 1 무인증 vs Tier 2 OAuth 2.0 PKCE",
        "- **Tier 1 · 무인증**: 정적 문서, 대시보드, 공용 도구. `authMode: \"none\"`으로 별도 로그인 없이 바로 열어요.",
        "- **Tier 2 · OAuth 2.0 PKCE**: 사용자별 권한과 데이터가 필요한 앱. `postMessage` + PKCE S256으로 서드파티 쿠키 없이 안전하게 로그인해요.",
        "",
        "## 3. URL · 권한 변경 시 보안 재승인",
        "- **`launchUrl` 또는 `mcpUrl`의 주소(경로 포함)**가 바뀌면 기존 화면을 바로 덮어쓰지 않고 **재승인 대기(`pending_reapproval`)**로 멈춰요.",
        "- `adminUrl` Origin 변경, `allowedOrigins` · `requestedScopes` · `browserPermissions` 추가, `authMode` 승격(`none → oauth`)도 관리자 재승인을 거쳐야 반영돼요.",
        "- 스킬 문서(`SKILL.md`)나 참고 파일 변경은 재승인 없이 자동으로 반영돼요(비밀키가 없을 때).",
      ].join("\n");

    case "build-mcp":
      return [
        "# 원격 MCP 커넥터 (`.mcp.json`)",
        "",
        "저장소 루트의 `.mcp.json`에 원격 주소(`http` 또는 `sse`)를 적어 두면 웹과 로컬 에이전트가 함께 사용할 수 있어요.",
        "",
        "## 1. 최소 예시 (`.mcp.json`)",
        "```json",
        JSON.stringify(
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
        ),
        "```",
        "",
        "- **`http` (Streamable HTTP, 권장)** · **`sse`**: Cowork가 원격 도구 서버로 정상 등록해요.",
        "- **`stdio` (`command` 방식)**: 내 PC에서만 실행되는 로컬 서버라 Cowork 서버는 **오류 없이 건너뛰고 진단 안내(`info`)**로만 알려 줘요.",
        "- 인증 토큰이나 API 키는 `.mcp.json`에 직접 적지 마세요. 비밀키 스캔에 걸려 반영이 차단돼요.",
        "",
        "## 2. listTools() 캐시 · 새로고침",
        "- 동기화나 도구 새로고침(`POST /api/v1/plugins/:slug/refresh-mcp-tools`) 시 도구 수와 토큰 추정치를 집계해 캐시해요.",
        "- 관리자는 `POST /api/v1/plugins/:slug/refresh-mcp-tools`로 수동 새로고침할 수 있어요.",
        "",
        "## 3. 에이전트 권한 모드",
        "- `read_only`: 읽기 전용 도구만 허용하고 쓰기 호출을 차단해요.",
        "- `ask_write`: 쓰기 도구는 대화방 승인 카드를 거쳐 실행해요(권장).",
        "- `auto_allow`: 연결된 에이전트가 도구를 즉시 실행하도록 허용해요.",
      ].join("\n");

    case "secret-safety":
      return [
        "# 민감정보 실수 방지 체크리스트",
        "",
        "Git에 올린 파일은 기록에 오래 남아요. 푸시하기 전에 아래 3가지만 꼭 확인해요.",
        "",
        "## 1. 절대 커밋하면 안 되는 것",
        "- `.env`, `.env.local`, `.env.production` 같은 환경 변수 파일",
        "- Git 개인 액세스 토큰 (`ghp_*`, `github_pat_*`, `glpat-*`)",
        "- AI · 클라우드 API 키 (`sk-*`, `AKIA*`, 서비스 계정 JSON)",
        "- 사내 관리자 비밀번호, DB 접속 주소, SSH 개인키(`*.pem`, `id_rsa`)",
        "- 고객 이름·이메일·전화번호 같은 실제 개인정보",
        "",
        "## 2. 복사해서 쓰는 `.gitignore` 예시",
        "```gitignore",
        "# 비밀값 · 환경 변수",
        ".env",
        ".env.*",
        "*.pem",
        "*.key",
        "secrets/",
        "",
        "# 로컬 에이전트 연결 · 임시 파일",
        ".mcp.json",
        ".claude/skills/",
        ".cursor/skills/",
        ".codex/skills/",
        "```",
        "",
        "> 참고: `.mcp.json`에 원격 공개 주소만 담아 팀과 공유하고 싶다면 비밀 헤더/토큰이 전혀 없는지 확인한 뒤 예외적으로 추적하세요.",
        "",
        "## 3. 실수로 올렸을 때 Cowork의 자동 보호",
        "- Cowork는 Git 동기화 중 모든 스킬·참고 파일·MCP 헤더를 자동으로 검사해요.",
        "- 비밀키 패턴이 발견되면 **원문 문자열을 DB·로그·화면에 전혀 남기지 않고** 해당 스킬/헤더 반영을 즉시 막아요.",
        "- `/builder/plugins/$slug`의 **진단 · 경고** 탭에서 어느 파일 경로가 막혔는지 확인할 수 있어요.",
        "- 이미 Git에 커밋된 키는 파일만 지워도 안전한 게 아니므로, **해당 서비스에서 키를 즉시 폐기하고 새로 발급**하세요.",
      ].join("\n");

    case "reference":
      return [
        "# HTTP · MCP · 웹훅 엔드포인트 (ADR-0021)",
        "",
        "## 1. 활성 엔드포인트",
        `- \`POST ${mcpUrl}\`: Remote MCP (Streamable HTTP · OAuth 2.1 / Bearer PAT)`,
        "- `GET /api/v1/builder/sources`: Git 연결(1:N) + 공개 URL/인덱스 소스 통합 조회 (`apps.publish` / `apps.approve`)",
        "- `POST /api/v1/builder/sources/connections/verify`: 호스팅 연결·토큰 실시간 검증 (`apps.approve`)",
        "- `POST /api/v1/builder/sources/connections`: 다중 Git 연결 생성 + 웹훅 시크릿 발급 (`apps.approve`)",
        "- `PATCH /api/v1/builder/sources/connections/:id`: 연결 수정 (Base URL 변경 시 새 토큰 필수)",
        "- `DELETE /api/v1/builder/sources/connections/:id`: 연결 소프트 삭제 (기존 플러그인은 무중단 경고)",
        "- `POST /api/v1/builder/sources/connections/:id/rotate-webhook`: 웹훅 시크릿 재발급",
        "- `POST /api/v1/builder/sources/connections/:id/scan`: 규격 파일 보유 후보 저장소 스캔",
        "- `POST /api/v1/builder/sources/connections/:id/repos`: 후보 저장소 등록",
        "- `PATCH /api/v1/builder/sources/connections/:id/repos/:repoId`: 저장소 활성화/비활성화 (활성화 시 자동 동기화)",
        "- `POST /api/v1/builder/sources/connections/:id/repos/:repoId/sync`: 개별 저장소 지금 동기화",
        "- `DELETE /api/v1/builder/sources/connections/:id/repos/:repoId`: 추적 저장소 제거",
        "- `POST /api/v1/builder/sources/public`: 공개 URL 1줄 직접 연결 또는 공개 인덱스 구독 (무토큰)",
        "- `PATCH /api/v1/builder/sources/public/:slug`: 공개 소스 설정 수정",
        "- `POST /api/v1/builder/sources/public/:slug/sync`: 공개 소스 지금 동기화",
        "- `DELETE /api/v1/builder/sources/public/:slug`: 공개 소스 제거",
        "- `POST /api/v1/webhooks/git/:connectionId`: 선택형 Git 웹훅 수신 (HMAC-SHA256 / GitLab Token)",
        "- `POST /api/v1/plugins/:slug/sync`: 개별 플러그인 지금 동기화 (`apps.approve`)",
        "- `PATCH /api/v1/plugins/:slug/sidebar-default`: 팀 기본 사이드바 노출·순서 변경 (`apps.approve`)",
        "- `PUT /api/v1/plugins/sidebar-default/order`: 팀 기본 사이드바 일괄 순서 저장 (`apps.approve`)",
        "- `PUT /api/v1/plugins/sidebar-prefs`: 개인 사이드바 숨김·순서 덮어쓰기 저장",
        "- `DELETE /api/v1/plugins/sidebar-prefs/:slug`: 개인 설정 항목 초기화 (팀 기본값 복귀)",
        "- `DELETE /api/v1/plugins/sidebar-prefs`: 개인 사이드바 설정 전체 초기화",
        "- `GET /api/v1/builder/plugins/:slug/tools`: 도구 목록 · 입력 스키마 조회",
        "- `POST /api/v1/builder/plugins/:slug/test`: 도구 테스트 실행 (내장 기본 슬러그: `_cowork`)",
        "- `POST /api/v1/plugins/:slug/refresh-mcp-tools`: MCP 도구 캐시 수동 새로고침",
        "- `GET /api/v1/plugins/:slug/agents`: 에이전트별 연결 상태 · `requires` 충족 목록 조회",
        "",
        "## 2. 폐지된 수동 쓰기 엔드포인트 (`410 Gone` · `PLUGIN_SOURCE_GIT_ONLY`)",
        "- `POST /api/v1/apps`, `PATCH /api/v1/apps/:slug`",
        "- `PATCH /api/v1/plugins/:slug`, `PUT/DELETE /api/v1/plugins/:slug/skill/file`",
        "- `POST /api/v1/catalog/items`, `PATCH /api/v1/catalog/items/:itemType/:slug`",
        "- `POST /api/v1/catalog/items/:itemType/:slug/revisions`",
        "",
        "## 3. 공개 인덱스 레포 규격 (`.cowork-plugin/marketplace.json`)",
        "- 중앙 크롤러 서버 없이 각 Cowork 인스턴스가 공개 URL을 직접 읽어 와요.",
        "- 각 항목의 `repoUrl`은 SSRF 가드를 통과하는 공개 `http(s)` 주소여야 하며, 대상 저장소에도 `.cowork-plugin/plugin.json`이 있어야 해요.",
      ].join("\n");

    case "oauth-scopes":
      return [
        "# OAuth 스코프 · 권한",
        "",
        "- `identity:read`: 내 프로필 · 역할 정보 읽기",
        "- `org:read`: 워크스페이스 멤버 · 팀 트리 읽기",
        "- `notifications:write`: Cowork 통합 알림 발송",
        "- `calendar:write`: Cowork 통합 캘린더 일정 동기화",
        "- `files:read` / `files:write`: 이 앱의 첨부 파일 읽기 · 업로드 · 삭제",
        "- `ontology:read` / `ontology:propose` / `ontology:write`: 워크스페이스 지식베이스 읽기 · 초안 제안 · 즉시 반영",
        "- `projects:write`: 프로젝트 온보딩 · 등록",
        "- `catalog:read`: 플러그인 카탈로그 · 스킬 읽기",
        "- `mcp:read`: Remote MCP 연결",
      ].join("\n");
  }
}
