/**
 * ADR-0016 §2.11 대상별 선제 온보딩 DM 및 빌더 도우미 위임 첫 인사 문구를 생성하는 순수 도메인 정책입니다.
 * 1회 멱등 발송을 위해 사용자별 고정 clientMsgId 규약을 함께 제공합니다.
 */
export class OnboardingMessagePolicy {
  private static readonly PERMISSION_LABELS: Readonly<Record<string, string>> = {
    "settings.read": "워크스페이스 설정 조회",
    "settings.manage": "워크스페이스 설정 관리",
    "directory.read": "멤버·팀 조회",
    "directory.manage": "멤버·팀 관리",
    "roles.read": "역할·권한 조회",
    "roles.manage": "역할·권한 관리",
    "audit.read": "감사 로그 조회",
    "agents.use": "에이전트·대화 사용",
    "agents.manage": "에이전트·AI 키 관리",
    "apps.use": "플러그인 사용",
    "apps.publish": "팀 플러그인 게시",
    "apps.approve": "플러그인 승인·관리",
    "knowledge.read": "지식베이스 조회",
    "knowledge.propose": "지식베이스 변경 제안",
    "knowledge.write": "지식베이스 직접 편집·승인",
  };

  static onboardingClientMsgId(userId: string): string {
    return `onboarding:${userId}`;
  }

  static handoffClientMsgId(runId: string): string {
    return `builder-handoff:${runId}`;
  }

  static buildOnboardingDm(params: {
    displayName: string;
    role: "owner" | "admin" | "member";
    roleNames: ReadonlyArray<string>;
    permissions: ReadonlyArray<string>;
  }): string {
    if (params.role === "owner") {
      return [
        `안녕하세요, ${params.displayName}님! 워크스페이스를 함께 돌보는 **시스템 도우미**예요.`,
        "",
        "먼저 우리 팀의 **지식베이스**(`/knowledge`)에 기본 정보를 채워 두면, 저와 팀 에이전트가 훨씬 정확하게 도울 수 있어요. 편하게 아래 내용을 답장으로 알려 주세요.",
        "1. Git 호스팅 주소 (예: GitHub, GitLab, 자체 호스팅 주소)",
        "2. 주요 제품 · 서비스 이름과 한 줄 설명",
        "3. 주로 쓰는 도메인 · 인프라 주소",
        "4. 꼭 지켜야 할 팀 규칙 · 배포 원칙",
        "",
        "채널이나 DM에서 `@시스템 도우미`로 언제든 불러 주시고, 필요한 업무 도구는 **플러그인**으로 연결해 바로 쓸 수 있어요.",
        "",
        "혹시 **플러그인 제작**이나 **로컬 에이전트**(Claude Code · Codex · Antigravity) 연결에도 관심이 있으신가요? 원하시면 **빌더 도우미**와 연결해 0단계 온보딩을 바로 안내해 드릴게요.",
      ].join("\n");
    }

    const roleTitle = params.roleNames.length > 0 ? params.roleNames.join(", ") : "멤버";
    const scopes = OnboardingMessagePolicy.summarizePermissions(params.permissions);
    const scopeLine =
      scopes.length > 0
        ? `- 가능한 범위: ${scopes.join(" · ")}`
        : "- 가능한 범위: 채널 대화와 기본 안내 조회";

    return [
      `환영해요, ${params.displayName}님! 워크스페이스 안내를 맡은 **시스템 도우미**예요.`,
      "",
      "**첫 3분 시작하기**",
      "1. 채널이나 이 대화방에서 `@시스템 도우미`로 질문해 보세요. (예: \"우리 팀 지식베이스 핵심 항목 요약해 줘\")",
      "2. **로컬 에이전트 연결**(Claude Code · Codex · Antigravity): `/builder/docs/local-agents`에서 온보딩 프롬프트 1번만 복사해 붙여 넣고, 브라우저 로그인을 1회 승인하면 끝나요.",
      "3. 워크스페이스에 설치된 **플러그인**으로 사내 앱과 업무 도구를 한곳에서 바로 쓸 수 있어요.",
      "",
      `- 현재 역할: **${roleTitle}**`,
      scopeLine,
      "",
      "지식베이스(`/knowledge`)에 남기고 싶은 팀 정보나 궁금한 점이 있으면 편하게 말씀해 주세요.",
      "",
      "플러그인 제작이나 로컬 에이전트 연결 중 막히면 **빌더 도우미**와 연결해 0단계 온보딩을 바로 안내해 드릴게요.",
    ].join("\n");
  }

  static buildBuilderHandoffGreeting(params: {
    displayName: string;
    contextSummary: string;
    preferredTool?: string | null;
    publicUrl: string;
  }): string {
    const cleanUrl = params.publicUrl.trim().replace(/\/+$/, "") || "http://localhost:3000";
    const mcpUrl = `${cleanUrl}/mcp`;
    const toolNote = params.preferredTool?.trim()
      ? `선택하신 도구: **${params.preferredTool.trim()}**\n`
      : "";
    const contextLine = params.contextSummary.trim()
      ? `시스템 도우미에게 전달받은 내용: ${params.contextSummary.trim()}\n`
      : "";

    return [
      `안녕하세요, ${params.displayName}님! Git 기반 플러그인 연결과 로컬 에이전트 설정을 돕는 **빌더 도우미**예요.`,
      "",
      contextLine + toolNote,
      "**가장 쉬운 4단계 플러그인 연결 안내** (`/builder/sources`)",
      "1. **읽기 전용 토큰 발급**: GitHub(Fine-grained PAT, Contents Read-only) · GitLab(`read_repository`) · Gitea(`read:repository`)에서 최소 권한 토큰을 만듭니다.",
      "2. **소스 연결 및 활성화**: `/builder/sources`에서 연결 테스트 → 규격 파일이 감지된 후보 저장소를 클릭해 활성화합니다. (무설정 5분 자동 폴링 기본, 웹훅은 선택)",
      "3. **표준 규격 파일 작성**: `.fellow-plugin/plugin.json`(단일) 또는 `.fellow-plugin/marketplace.json`(1:N 번들·공개 인덱스)을 두고, 같은 폴더의 `skills/*/SKILL.md`, `.mcp.json`(`http`/`sse` 원격 서버), 로고(`.fellow-plugin/logo.png` 자동 감지 또는 `logo` 필드)를 연결하면 자동으로 읽습니다.",
      "4. **민감정보 실수 방지**: `.env`, API 키, PAT, 비밀번호는 절대 커밋하지 말고 `${ENV_VAR}` 이름표만 적어 주세요. 비밀키 패턴이 감지되면 원문 노출 없이 반영을 차단하고 `/builder/plugins/$slug`에 경고만 남깁니다.",
      "",
      "로컬 에이전트(Claude Code · Codex · Antigravity) 연결 가이드(`/builder/docs/local-agents`) · **복사형 온보딩 프롬프트**:",
      "```text",
      `공식 Fellow 플러그인(https://github.com/haekii-studio/fellow)을 설치·갱신하고, ${mcpUrl} 를 이 프로젝트 폴더의 Fellow MCP로 연결해 줘.`,
      "다른 워크스페이스와 섞이지 않도록 현재 폴더 안의 .mcp.json, AGENTS.md, .agents/ 경로에만 격리해서 설정하고,",
      "토큰이나 헤더 없이 OAuth 2.1 브라우저 로그인 기준으로 연결해 줘. (Antigravity mcp_config.json은 serverUrl 키 사용)",
      "브라우저 승인이 끝나면 ontology_pinned_summary로 연결 응답을 확인해 줘.",
      "```",
      "",
      "웹 수동 등록·수정 폼은 폐지되었고 모든 변경은 Git 저장소 커밋으로만 반영됩니다. 진행하다 막히는 단계가 있으면 오류 메시지(비밀값 제외)만 그대로 붙여 넣어 주세요!",
    ]
      .filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""))
      .join("\n");
  }

  private static summarizePermissions(permissions: ReadonlyArray<string>): string[] {
    const labels: string[] = [];
    for (const key of permissions) {
      const label = OnboardingMessagePolicy.PERMISSION_LABELS[key];
      if (label && !labels.includes(label)) {
        labels.push(label);
      }
    }
    return labels.slice(0, 8);
  }
}
