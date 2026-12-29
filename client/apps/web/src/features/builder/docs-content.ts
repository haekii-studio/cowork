export type BuilderDocSectionId =
  | "getting-started"
  | "local-agents"
  | "build-plugin"
  | "reference";

export type LocalAgentToolId = "claude" | "codex" | "antigravity";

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
      "로컬·Git 원본에서 작성한 가이드·스킬·플러그인을 스냅샷 허브에 배포(publish)하고, 로컬 에이전트와 안전하게 연결하는 흐름을 안내해요.",
  },
  {
    id: "local-agents",
    label: "로컬 에이전트 연결",
    crumb: "0단계 시각 가이드",
    title: "로컬 에이전트에 Cowork 연결하기",
    summary:
      "환경 준비부터 폴더 단위 멀티 워크스페이스 격리, 연결 확인과 스냅샷 배포까지 4단계로 천천히 따라 해 보세요. 막히면 빌더 도우미 DM에서 바로 물어볼 수 있어요.",
  },
  {
    id: "build-plugin",
    label: "플러그인 만들기",
    crumb: "스냅샷 배포 모델",
    title: "팀 전용 플러그인 만들기",
    summary:
      "가이드와 스킬은 로컬·Git 원본에서 관리하고 로컬 에이전트(MCP)나 CI(CLI)로 publish해요. 웹 화면은 버전·내용 확인, 연결 테스트, 권한·에이전트 연결에 집중해요.",
  },
  {
    id: "reference",
    label: "규격 레퍼런스",
    crumb: "API · MCP 규격",
    title: "플러그인 · MCP 규격 레퍼런스",
    summary:
      "Remote MCP 주소, 스냅샷 publish API, 공식 카탈로그 구독 슬롯, OAuth 2.0 스코프를 한눈에 확인해요.",
  },
] as const;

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
  sectionId: BuilderDocSectionId,
  origin: string,
  serverAlias = "cowork",
): string {
  const cleanOrigin = normalizeOrigin(origin);
  const mcpUrl = `${cleanOrigin}/mcp`;
  const alias = normalizeServerAlias(serverAlias);
  const installSnippets = getPluginInstallSnippets(cleanOrigin, alias);
  const prompt = buildOnboardingPrompt({ origin: cleanOrigin, serverAlias: alias });

  switch (sectionId) {
    case "getting-started":
      return [
        "# Cowork 에이전틱 빌더 시작하기",
        "",
        "Cowork 에이전틱 빌더는 플러그인·가이드·스킬의 **스냅샷 허브**예요. 수정 원본은 로컬과 Git에 두고, 배포 결과물만 안전하게 모아 관리합니다.",
        "",
        "## 시작 진입점 2가지",
        "- **0단계 시각 가이드**: 환경 준비부터 폴더 격리, 연결 확인까지 4단계로 따라 합니다.",
        "- **빌더 도우미 DM**: 기본 에이전트와의 대화에서 막힌 단계를 바로 질문하고 해결합니다.",
        "",
        "## 핵심 흐름",
        `1. **로컬 에이전트 연결**: 현재 워크스페이스 주소(\`${mcpUrl}\`)를 프로젝트 폴더에 격리 연결합니다.`,
        "2. **스냅샷 publish**: 가이드와 스킬 모두 로컬·Git 원본에서 로컬 에이전트(MCP)나 CI(CLI)로 publish합니다.",
        "3. **웹에서 점검 · 관리**: 버전과 내용을 확인하고 연결 테스트, 권한, 에이전트 연결을 관리합니다.",
      ].join("\n");

    case "local-agents":
      return [
        "# 로컬 에이전트에 Cowork 연결하기 (0단계 시각 가이드)",
        "",
        `현재 워크스페이스 MCP 주소: \`${mcpUrl}\``,
        "",
        "## 1단계. 연결 준비 (원클릭 브라우저 로그인 · OAuth 2.1)",
        "- 별도 토큰(PAT)이나 환경 변수를 만들 필요가 없어요.",
        "- 공식 `cowork` 플러그인을 설치하고 MCP 주소만 등록하면 첫 연결 때 열리는 브라우저 로그인 창에서 바로 승인됩니다.",
        "- CI · 헤드리스 자동화처럼 브라우저 로그인을 못 쓰는 환경만 내 계정 > 보안 · 연결 · 토큰에서 PAT를 발급해 사용하세요.",
        "- 연결할 프로젝트 폴더를 열고 `.gitignore`에 `.mcp.json`이 포함될 수 있게 준비합니다.",
        "",
        "## 2단계. 플러그인 설치 · 로컬 에이전트 연결",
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
        "## 3단계. 폴더 단위 멀티 워크스페이스 격리",
        "- 회사 A, 회사 B, 개인 프로젝트처럼 여러 워크스페이스를 함께 쓸 때는 폴더마다 `.mcp.json` · `AGENTS.md` · `.agents/`를 따로 둡니다.",
        "- 전역 설정만 지원하는 도구는 워크스페이스별 서버 이름(예: `cowork-acme`, `cowork-studio`)을 나누고 루트 `AGENTS.md`로 문맥을 묶습니다.",
        "- **1층(로컬 파일)**: 코딩 규칙과 핵심 스킬은 프로젝트 폴더에 내려받아 매 턴 적용합니다.",
        "- **2층(Remote MCP)**: 사내 지식베이스, 다른 플러그인 스킬, 실시간 도구는 필요할 때 검색·호출합니다.",
        "",
        "## 4단계. 연결 확인 및 스냅샷 배포",
        "- 로컬 에이전트에서 `cowork_check_drift`를 실행하거나 빌더 > 연결 테스트에서 응답을 확인합니다.",
        "- 가이드와 스킬은 모두 로컬·Git 원본에서 작성하고 로컬 에이전트(MCP)나 CI(CLI)로 `publish`해 스냅샷(버전 + CAS)을 올립니다.",
      ].join("\n");

    case "build-plugin":
      return [
        "# 팀 전용 플러그인 만들기",
        "",
        "Cowork 코어는 외부 Git 저장소에 직접 연결되지 않아요. 수정 원본은 로컬과 Git에 두고, Cowork는 버전 스냅샷과 CAS 파일을 보관하는 허브 역할을 합니다.",
        "",
        "## 가이드 · 스킬 단일 배포 흐름",
        "1. 로컬 또는 Git 저장소에서 `docs/guides/*`, `SKILL.md`, `references/*`를 수정합니다.",
        "2. 리뷰가 끝나면 로컬 에이전트(MCP)나 CI(CLI)로 `publish`합니다.",
        "3. 웹 빌더에서는 발행된 버전과 내용을 확인하고 연결 테스트, 권한, 에이전트 연결만 가볍게 관리합니다.",
        "",
        "## 플러그인 유형 3가지",
        "- **앱 · 화면**: 외부 웹 제품을 사이드바에 연결하고 OAuth 2.0 PKCE SSO로 계정을 연동합니다.",
        "- **MCP 커넥터**: Streamable HTTP 또는 SSE 엔드포인트를 연결해 에이전트에 도구를 노출합니다.",
        "- **스킬 · 지침**: 마크다운 절차서(`SKILL.md` · `references/*`)와 팀 가이드를 스냅샷으로 배포합니다.",
        "",
        "## 에이전트 권한 모드",
        "- `read_only`: 읽기 전용 도구만 허용하고 쓰기 호출을 차단합니다.",
        "- `ask_write`: 쓰기 도구는 대화방 승인 카드를 거쳐 실행합니다(권장).",
        "- `auto_allow`: 연결된 에이전트가 도구를 즉시 실행하도록 허용합니다.",
      ].join("\n");

    case "reference":
      return [
        "# 플러그인 · MCP 규격 레퍼런스",
        "",
        "## Remote MCP 엔드포인트",
        `- URL: \`${mcpUrl}\``,
        "- 프로토콜: Streamable HTTP",
        "- 기본 인증: OAuth 2.1 브라우저 로그인 (PKCE S256 · DCR · 토큰 복사 불필요)",
        "- CI/자동화 보조 인증: `Authorization: Bearer <COWORK_TOKEN>`",
        "",
        "## 스냅샷 배포 · 공식 카탈로그 구독",
        "- `POST /api/v1/catalog/items/:itemType/:slug/revisions`: 가이드·스킬·플러그인 새 버전 스냅샷 publish (`catalog:write` · `knowledge.write`)",
        "- `GET /api/v1/catalog/items/:itemType/:slug/revisions`: 발행된 스냅샷 이력 조회",
        "- `GET /api/v1/catalog/official/status`: 공식 카탈로그 URL 구독 상태 조회",
        "- `POST /api/v1/catalog/official/sync`: 공식 카탈로그(토큰 없음) 수동 동기화",
        "- 환경 변수: `COWORK_OFFICIAL_CATALOG_URL` (비워 두면 비활성, 네트워크 실패 시 부팅에 영향 없음)",
        "",
        "## 주요 OAuth 2.1 스코프",
        "- `identity:read`: 내 프로필 및 역할 조회",
        "- `org:read`: 멤버 목록 및 팀 구조 조회",
        "- `notifications:write`: 워크스페이스 알림 발송",
        "- `ontology:read` / `ontology:propose` / `ontology:write`: 지식베이스 조회 · 초안 제안 · 즉시 생성/수정/교체",
        "- `projects:write`: 새 저장소 프로젝트 온보딩 · 등록",
        "- `catalog:read` / `catalog:write`: 플러그인 · 스킬 카탈로그 조회 및 스냅샷 배포",
        "- `mcp:read`: Remote MCP 연결",
        "",
        "## 테스트 엔드포인트",
        "- `GET /api/v1/builder/plugins/:slug/tools`: 도구 목록 및 입력 스키마 조회",
        "- `POST /api/v1/builder/plugins/:slug/test`: 도구 테스트 실행 (내장 기본 도구 슬러그: `_cowork`)",
      ].join("\n");
  }
}
