export type BuilderDocSectionId =
  | "getting-started"
  | "local-agents"
  | "build-plugin"
  | "reference";

export type LocalAgentToolId = "antigravity" | "claude" | "codex";

export interface BuilderDocSectionMeta {
  readonly id: BuilderDocSectionId;
  readonly label: string;
  readonly crumb: string;
  readonly title: string;
  readonly summary: string;
}

export const BUILDER_DOC_SECTIONS: readonly BuilderDocSectionMeta[] = [
  {
    id: "getting-started",
    label: "시작하기",
    crumb: "에이전틱 빌더 소개",
    title: "Cowork 에이전틱 빌더 시작하기",
    summary:
      "워크스페이스 구성원을 위한 도구·스킬·화면을 하나의 플러그인으로 조합하고, 로컬 에이전트와 안전하게 연결하는 흐름을 안내합니다.",
  },
  {
    id: "local-agents",
    label: "로컬 에이전트 연결",
    crumb: "Cowork 플러그인 설치",
    title: "로컬 에이전트에 Cowork 연결하기",
    summary:
      "한 번 플러그인을 추가하면 워크스페이스에 등록된 사내 도구와 스킬을 로컬 에이전트에서 바로 불러올 수 있어요.",
  },
  {
    id: "build-plugin",
    label: "플러그인 만들기",
    crumb: "구성 요소 조합",
    title: "팀 전용 플러그인 만들기",
    summary:
      "앱 화면, 원격 MCP 도구, 절차 스킬 중 필요한 요소만 선택해 빠르게 워크스페이스에 배포할 수 있어요.",
  },
  {
    id: "reference",
    label: "규격 레퍼런스",
    crumb: "API · MCP 규격",
    title: "플러그인 · MCP 규격 레퍼런스",
    summary:
      "Remote MCP 엔드포인트, 인증 스코프, 권한 모드와 보안 가드 규칙을 한눈에 확인합니다.",
  },
] as const;

export function getLocalAgentSnippets(origin: string): Record<LocalAgentToolId, string> {
  const mcpUrl = `${origin.replace(/\/+$/, "")}/mcp`;
  return {
    antigravity: JSON.stringify(
      {
        mcpServers: {
          cowork: {
            url: mcpUrl,
            headers: {
              Authorization: "Bearer <COWORK_TOKEN>",
            },
          },
        },
      },
      null,
      2,
    ),
    claude: `claude mcp add --transport http cowork ${mcpUrl} \\\n  --header "Authorization: Bearer <COWORK_TOKEN>"`,
    codex: `codex mcp add cowork ${mcpUrl} \\\n  --bearer-token-env-var COWORK_TOKEN`,
  };
}

export function buildDocMarkdown(
  sectionId: BuilderDocSectionId,
  origin: string,
): string {
  const mcpUrl = `${origin.replace(/\/+$/, "")}/mcp`;
  const snippets = getLocalAgentSnippets(origin);

  switch (sectionId) {
    case "getting-started":
      return [
        "# Cowork 에이전틱 빌더 시작하기",
        "",
        "워크스페이스에서 사용할 플러그인(앱 화면 · 원격 MCP · 스킬 · 가이드)을 만들고 관리하는 전용 공간입니다.",
        "",
        "## 핵심 흐름",
        "1. **로컬 에이전트 연결**: 개인 액세스 토큰을 발급해 Antigravity · Claude Code · Codex에서 Cowork MCP를 연결합니다.",
        "2. **플러그인 제작 및 설정**: 앱, MCP 커넥터, 스킬을 생성하고 인증 · 에이전트 권한을 조합합니다.",
        "3. **연결 테스트**: 디버거에서 Cowork 기본 도구와 원격 MCP 도구의 응답·권한 동작을 바로 점검합니다.",
        "",
        `- Remote MCP 주소: \`${mcpUrl}\``,
      ].join("\n");

    case "local-agents":
      return [
        "# 로컬 에이전트에 Cowork 연결하기",
        "",
        "한 번 플러그인을 추가하면 워크스페이스에 등록된 사내 도구와 스킬을 로컬 에이전트에서 바로 불러올 수 있어요.",
        "",
        "## 1. 개인 액세스 토큰(PAT) 발급",
        "내 계정 > 보안 · 연결 · 토큰에서 `mcp:read` 권한이 포함된 토큰을 발급합니다.",
        "",
        "## 2. 클라이언트별 연결 설정",
        "### Antigravity",
        "```json",
        snippets.antigravity,
        "```",
        "",
        "### Claude Code",
        "```bash",
        snippets.claude,
        "```",
        "",
        "### Codex",
        "```bash",
        snippets.codex,
        "```",
      ].join("\n");

    case "build-plugin":
      return [
        "# 팀 전용 플러그인 만들기",
        "",
        "Cowork 플러그인은 필요한 요소만 선택해 조합할 수 있습니다.",
        "",
        "- **앱 · 화면 (UI / OAuth / MCP)**: 외부 웹 제품을 iframe과 OAuth 2.0 PKCE SSO로 안전하게 연결합니다.",
        "- **MCP 커넥터**: Streamable HTTP 또는 SSE 엔드포인트를 연결해 에이전트에 도구를 노출합니다.",
        "- **스킬 · 지침**: 마크다운 기반 절차서(`SKILL.md`)를 에이전트 문맥과 로컬 에이전트에 배포합니다.",
        "",
        "## 에이전트 권한 모드",
        "- `read_only`: 읽기 전용 도구만 자동 실행",
        "- `ask_write`: 쓰기 도구는 대화방 승인 카드를 거쳐 실행 (권장)",
        "- `auto_allow`: 연결된 모든 도구를 즉시 실행",
      ].join("\n");

    case "reference":
      return [
        "# 플러그인 · MCP 규격 레퍼런스",
        "",
        "## Remote MCP 엔드포인트",
        `- URL: \`${mcpUrl}\``,
        "- 프로토콜: Streamable HTTP",
        "- 인증 헤더: `Authorization: Bearer <COWORK_TOKEN>`",
        "",
        "## 주요 OAuth 2.0 스코프",
        "- `identity:read`: 내 프로필 및 역할 조회",
        "- `org:read`: 멤버 목록 및 팀 구조 조회",
        "- `notifications:write`: 워크스페이스 알림 발송",
        "- `ontology:read` / `ontology:propose`: 지식 허브 조회 및 초안 제안",
        "- `catalog:read`: 플러그인 · 스킬 카탈로그 조회",
        "- `mcp:read`: Remote MCP 연결",
        "",
        "## 테스트 엔드포인트",
        "- `GET /api/v1/builder/plugins/:slug/tools`: 도구 목록 및 입력 스키마 조회",
        "- `POST /api/v1/builder/plugins/:slug/test`: 도구 테스트 실행 (쓰기 도구는 권한 검증 적용)",
        "- 내장 기본 도구 테스트 슬러그: `_cowork`",
      ].join("\n");
  }
}
