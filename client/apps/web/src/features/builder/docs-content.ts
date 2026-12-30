export type BuilderDocSectionId =
  | "getting-started"
  | "quickstart"
  | "local-agents"
  | "workspace-isolation"
  | "troubleshooting"
  | "build-skills"
  | "build-app"
  | "build-mcp"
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
      "코워크 안과 밖을 잇는 단일 패키지 플러그인 구조와, 로컬·Git 원본에서 스냅샷으로 배포하는 기본 원칙을 한눈에 정리했어요.",
    toc: [
      { id: "sec-two-axes", label: "1. 코워크 안과 밖 2축" },
      { id: "sec-single-package", label: "2. 단일 패키지 플러그인" },
      { id: "sec-entry-points", label: "3. 시작 진입점 2가지" },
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
      { id: "sec-verify", label: "4. 확인 · 배포 흐름" },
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
    crumb: "연결 · 실행 진단",
    title: "문제 해결",
    summary:
      "OAuth 브라우저가 열리지 않거나 401/403 오류, 격리 마커 불일치, 스킬 역량 미충족이 생겼을 때 바로 확인할 수 있는 점검표예요.",
    toc: [
      { id: "sec-diagnosis", label: "1. 증상별 진단 표" },
      { id: "sec-verify-cmds", label: "2. 빠른 상태 점검" },
      { id: "sec-ask-helper", label: "3. 빌더 도우미에 묻기" },
    ],
  },

  // 플러그인 만들기
  {
    id: "build-skills",
    groupId: "build",
    groupLabel: "플러그인 만들기",
    label: "스킬 패키지 · requires 게이팅",
    crumb: "단일 패키지 · 역량 선언",
    title: "스킬 패키지 · requires 게이팅",
    summary:
      "플러그인은 가리지 않고 연결하고, 각 스킬이 요구하는 역량(requires)과 에이전트 보유 도구를 대조해 실행 자격을 자동으로 판단해요.",
    toc: [
      { id: "sec-dir-spec", label: "1. 디렉토리 규격" },
      { id: "sec-requires-tokens", label: "2. 영문 requires 토큰 표" },
      { id: "sec-frontmatter", label: "3. SKILL.md 프런트매터" },
      { id: "sec-publish", label: "4. 스냅샷 publish" },
    ],
  },
  {
    id: "build-app",
    groupId: "build",
    groupLabel: "플러그인 만들기",
    label: "앱 · 화면 + OAuth PKCE SSO",
    crumb: "인앱 화면 연동",
    title: "앱 · 화면 + OAuth PKCE SSO",
    summary:
      "외부 웹 제품을 사이드바에 연결하고 서드파티 쿠키 없이 1클릭 로그인을 연동해요. 언제든 같은 패키지에 스킬과 MCP를 함께 조합할 수 있어요.",
    toc: [
      { id: "sec-tiers", label: "1. Tier 1 vs Tier 2 비교" },
      { id: "sec-pkce-flow", label: "2. postMessage PKCE 흐름" },
      { id: "sec-origin-security", label: "3. Origin · 재승인 점검" },
      { id: "sec-compose", label: "4. 스킬 · MCP 함께 조합" },
    ],
  },
  {
    id: "build-mcp",
    groupId: "build",
    groupLabel: "플러그인 만들기",
    label: "원격 MCP 커넥터",
    crumb: "도구 서버 연동",
    title: "원격 MCP 커넥터",
    summary:
      "Streamable HTTP 또는 SSE 엔드포인트를 등록해 웹 에이전트와 로컬 에이전트에 외부 도구를 안전하게 연결해요.",
    toc: [
      { id: "sec-transport", label: "1. 전송 프로토콜 규격" },
      { id: "sec-tool-cache", label: "2. listTools() 캐시 · 갱신" },
      { id: "sec-permissions", label: "3. 에이전트 권한 모드" },
    ],
  },

  // 레퍼런스
  {
    id: "reference",
    groupId: "ref",
    groupLabel: "레퍼런스",
    label: "HTTP · MCP 엔드포인트",
    crumb: "API · 구독 규격",
    title: "HTTP · MCP 엔드포인트",
    summary:
      "Remote MCP 주소, 스냅샷 publish API, 도구 테스트, 공식 카탈로그 구독 환경 변수를 한곳에 모았어요.",
    toc: [
      { id: "sec-endpoints", label: "1. 전체 엔드포인트 표" },
      { id: "sec-official-catalog", label: "2. 공식 카탈로그 구독" },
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
  return typeof raw === "string" && (raw === "build-plugin" || VALID_DOC_SECTION_IDS.has(raw as BuilderDocSectionId));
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
        "Cowork 에이전틱 빌더는 플러그인·가이드·스킬의 **스냅샷 허브**예요. 수정 원본은 로컬과 Git에 두고, 배포 결과물만 안전하게 모아 관리합니다.",
        "",
        "## 1. Cowork 2축",
        "- **코워크 안**: 채널·DM 협업과 사내 앱, 연결된 플러그인의 스킬·MCP를 활용하는 웹 에이전트.",
        "- **코워크 밖**: Claude Code · Codex · Antigravity 등 로컬 에이전트가 팀 규칙·스킬·지식베이스를 준수하며 제품을 만드는 환경.",
        "",
        "## 2. 단일 패키지 플러그인",
        "하나의 플러그인 패키지 안에 아래 3가지를 자유롭게 조합할 수 있어요.",
        "- **앱 화면 (0~1개)**: 워크스페이스 사이드바에서 여는 UI (`launchUrl` 기반).",
        "- **스킬 (0~N개 폴더)**: `.agents/skills/<slug>/` 규격의 `SKILL.md`와 보조 파일.",
        "- **원격 MCP (0~N개)**: Streamable HTTP / SSE 도구 서버.",
        "앱으로 시작한 패키지에도 언제든 빌더에서 스킬이나 MCP를 함께 추가할 수 있어요.",
        "",
        "## 3. 시작 진입점 2가지",
        "- **0단계 시각 가이드**: 환경 준비부터 폴더 격리, 연결 확인까지 4단계로 따라 합니다.",
        "- **빌더 도우미 DM**: 기본 에이전트와의 대화에서 막힌 단계를 바로 질문하고 해결합니다.",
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
        "## 4단계. 연결 확인 · 스냅샷 배포",
        "- `cowork_check_drift` 호출로 `up_to_date` 상태를 확인합니다.",
        `- 스냅샷 배포 API: \`POST ${cleanOrigin}/api/v1/catalog/items/skill/<slug>/revisions\``,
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
        "| 401 / 403 토큰 만료 · 권한 부족 | 세션이 만료됐거나 필요한 OAuth 스코프가 빠짐 | 에이전트 MCP 재인증(다시 로그인)을 진행하고, 관리자 역할 권한과 요청 스코프를 확인하세요. |",
        "| 프로젝트 격리 마커 불일치 | 다른 워크스페이스 별칭을 참조하거나 `.mcp.json`과 `AGENTS.md`가 어긋남 | 루트 `AGENTS.md`의 서버 별칭과 `.mcp.json` 주소를 현재 워크스페이스와 일치시키세요. |",
        "| 스킬이 비활성(미충족)으로 나와요 | 스킬 `requires` 역량(예: `filesystem`, `shell`, `mcp:cloudflare`)을 에이전트가 보유하지 않음 | 해당 역량을 제공하는 도구·원격 MCP를 연결하면 자동으로 활성 전환돼요. |",
        "| MCP 도구 목록이 예전 그대로예요 | `listTools()` 캐시가 남아 있음 | 빌더에서 `연결 테스트`를 실행하거나 수동 새로고침(`refresh-mcp-tools`)을 호출하세요. |",
        "",
        "해결되지 않으면 좌측 다이렉트 메시지의 **빌더 도우미**에게 오류 문구를 붙여 넣어 바로 물어보세요.",
      ].join("\n");

    case "build-skills":
      return [
        "# 스킬 패키지 · requires 게이팅",
        "",
        "플러그인은 가리지 않고 연결하고, 각 스킬이 요구하는 역량(`requires`)과 에이전트 보유 도구를 대조해 자동 활성화해요.",
        "",
        "## 1. 디렉토리 규격",
        "```text",
        ".agents/skills/",
        "  backend-engineering/",
        "    SKILL.md                    # 진입점 (선로드 description + 본문)",
        "    references/",
        "      directory-structure.md    # 온디맨드 참조 문서",
        "      error-handling.md",
        "```",
        "",
        "## 2. 영문 requires 토큰 규격",
        "| 토큰 | 의미 | 웹 에이전트 | 로컬 코딩 에이전트 |",
        "| --- | --- | --- | --- |",
        "| `none` | 추가 도구 불필요 (순수 지식 · 설계 · 리뷰) | 즉시 활성 | 즉시 활성 |",
        "| `filesystem` | 저장소 파일 읽기 · 쓰기 | 도구 연결 시 활성 | 즉시 활성 |",
        "| `shell` | 터미널 명령 · 테스트 실행 | 샌드박스 연결 시 활성 | 즉시 활성 |",
        "| `git` | 브랜치 · 커밋 · 태그 작업 | 도구 연결 시 활성 | 즉시 활성 |",
        "| `bin:<cli>` | 특정 CLI 바이너리 (예: `bin:gh`) | 미충족 사유 표시 | 설치 시 활성 |",
        "| `mcp:<key>` | 특정 원격 MCP (예: `mcp:cloudflare`) | 해당 MCP 연결 시 활성 | 해당 MCP 연결 시 활성 |",
        "",
        "## 3. SKILL.md 프런트매터 예시",
        "```yaml",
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
        "```",
        "",
        "## 4. 스냅샷 publish",
        "```bash",
        `curl -X POST ${cleanOrigin}/api/v1/catalog/items/skill/backend-engineering/revisions \\`,
        '  -H "Authorization: Bearer $COWORK_TOKEN" \\',
        '  -H "Content-Type: application/json" \\',
        "  -d '{ \"version\": \"0.3.3\" }'",
        "```",
      ].join("\n");

    case "build-app":
      return [
        "# 앱 · 화면 + OAuth PKCE SSO",
        "",
        "외부 웹 제품을 사이드바에 연결하고 서드파티 쿠키 없이 1클릭 로그인을 연동해요. 앱은 언제든 같은 패키지에 스킬과 MCP를 함께 조합할 수 있어요.",
        "",
        "## 1. Tier 1 무인증 vs Tier 2 OAuth 2.0 PKCE",
        "- **Tier 1 · 무인증**: 정적 문서, 대시보드, 공용 도구. 별도 로그인 없이 즉시 열어요.",
        "- **Tier 2 · OAuth 2.0 PKCE**: 사용자별 권한과 데이터가 필요한 앱. `postMessage` + PKCE S256으로 서드파티 쿠키 없이 인증해요.",
        "",
        "## 2. postMessage PKCE 브리지 흐름",
        "1. iframe 앱 열기 → `authorize` 요청 (PKCE)",
        "2. Cowork 동의 카드 → 요청 스코프 1클릭 허용",
        "3. 인가 코드(`code`) 전달 → 앱 백엔드에서 토큰 안전 교환",
        "",
        "## 3. 허용 Origin · 재승인 보안 체크리스트",
        "- 운영 환경은 `https://` 정확한 Origin만 등록해요.",
        "- 허용 Origin이나 요청 스코프를 늘리면 관리자 보안 재승인이 자동으로 걸려요.",
        "- 앱 UI만으로 시작한 플러그인도 나중에 빌더 `구성 요소`에서 스킬이나 MCP를 추가해 에이전트에 연결할 수 있어요.",
      ].join("\n");

    case "build-mcp":
      return [
        "# 원격 MCP 커넥터",
        "",
        "Streamable HTTP 또는 SSE 엔드포인트를 등록해 웹 에이전트와 로컬 에이전트에 외부 도구를 안전하게 연결해요.",
        "",
        "## 1. 전송 프로토콜 규격",
        "- **Streamable HTTP (권장)**: 단일 HTTPS 엔드포인트로 요청/응답과 스트리밍을 처리해요.",
        "- **SSE**: 기존 Server-Sent Events 기반 원격 MCP 서버를 호환 연결해요.",
        "",
        "## 2. listTools() 캐시 · 새로고침",
        "- 등록·수정·연결 테스트(`/api/v1/builder/plugins/:slug/test-mcp`) 시 도구 수와 토큰 추정치를 즉시 집계해 캐시해요.",
        "- 관리자는 `POST /api/v1/plugins/:slug/refresh-mcp-tools`로 수동 새로고침할 수 있어요.",
        "- 캐시가 비었거나 24시간이 지나면 런타임에서 비동기(Lazy Stale)로 자동 보정해요.",
        "",
        "## 3. 에이전트 권한 모드",
        "- `read_only`: 읽기 전용 도구만 허용하고 쓰기 호출을 차단해요.",
        "- `ask_write`: 쓰기 도구는 대화방 승인 카드를 거쳐 실행해요(권장).",
        "- `auto_allow`: 연결된 에이전트가 도구를 즉시 실행하도록 허용해요.",
      ].join("\n");

    case "reference":
      return [
        "# HTTP · MCP 엔드포인트",
        "",
        `- \`${mcpUrl}\`: Remote MCP (Streamable HTTP · OAuth 2.1 / Bearer PAT)`,
        "- `POST /api/v1/catalog/items/:itemType/:slug/revisions`: 스냅샷 publish (CAS 보관)",
        "- `GET /api/v1/catalog/items/:itemType/:slug/revisions`: 발행된 스냅샷 이력 조회",
        "- `GET /api/v1/catalog/official/status`: 공식 카탈로그 URL 구독 상태 조회 (토큰 없음)",
        "- `POST /api/v1/catalog/official/sync`: 공식 카탈로그 수동 동기화",
        "- `GET /api/v1/builder/plugins/:slug/tools`: 도구 목록 · 입력 스키마 조회",
        "- `POST /api/v1/builder/plugins/:slug/test`: 도구 테스트 실행 (내장 기본 슬러그: `_cowork`)",
        "- `POST /api/v1/builder/plugins/:slug/test-mcp`: 원격 MCP 연결 테스트 · `listTools()` 집계",
        "- `POST /api/v1/plugins/:slug/refresh-mcp-tools`: MCP 도구 캐시 수동 새로고침",
        "",
        "## 공식 카탈로그 구독 설정",
        "- 환경 변수 `COWORK_OFFICIAL_CATALOG_URL`에 공식 카탈로그 주소 1곳을 지정하면 별도 토큰 없이 구독해요.",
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
