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
        "혹시 **플러그인 제작**이나 **로컬 에이전트**(Antigravity · Claude Code · Codex) 연결에도 관심이 있으신가요? 원하시면 **빌더 도우미**와 연결해 0단계 온보딩을 바로 안내해 드릴게요.",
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
      "기본 사용법부터 짧게 알려 드릴게요.",
      "- 채널이나 대화방에서 `@시스템 도우미`로 멘션하면 요약·질문·일정 등록을 바로 도울 수 있어요.",
      "- 워크스페이스에 설치된 **플러그인**을 통해 사내 앱과 업무 도구를 한곳에서 쓸 수 있어요.",
      `- 현재 역할: **${roleTitle}**`,
      scopeLine,
      "",
      "궁금한 점이나 지식베이스(`/knowledge`)에 남기고 싶은 팀 정보가 있으면 편하게 말씀해 주세요.",
      "",
      "혹시 **플러그인 제작**이나 **로컬 에이전트**(Antigravity · Claude Code · Codex) 연결에도 관심이 있으신가요? 원하시면 **빌더 도우미**와 연결해 0단계 온보딩을 바로 안내해 드릴게요.",
    ].join("\n");
  }

  static buildBuilderHandoffGreeting(params: {
    displayName: string;
    contextSummary: string;
    preferredTool?: string | null;
    publicUrl: string;
  }): string {
    const cleanUrl = params.publicUrl.trim().replace(/\/+$/, "") || "http://localhost:3000";
    const toolNote = params.preferredTool?.trim()
      ? `선택하신 도구: **${params.preferredTool.trim()}**\n`
      : "";
    const contextLine = params.contextSummary.trim()
      ? `시스템 도우미에게 전달받은 내용: ${params.contextSummary.trim()}\n`
      : "";

    return [
      `안녕하세요, ${params.displayName}님! 코워크 밖 빌더 작업을 돕는 **빌더 도우미**예요.`,
      "",
      contextLine + toolNote,
      "아래 **0단계 온보딩 가이드**(`/builder/docs/local-agents`)에서 환경 준비부터 연결 확인까지 순서대로 따라오실 수 있어요.",
      "",
      "로컬 에이전트에 바로 붙여 넣을 수 있는 **복사형 온보딩 프롬프트**:",
      "```text",
      `Cowork 워크스페이스(${cleanUrl})를 이 프로젝트 폴더에 연결해 줘.`,
      "다른 워크스페이스와 섞이지 않도록 현재 폴더 안의 .mcp.json, AGENTS.md, .agents/ 경로에만 격리해서 설정하고,",
      "비밀키 원문은 채팅이나 파일에 직접 적지 말고 OS 키체인 로그인 기준으로 준비해 줘.",
      "연결이 끝나면 지식베이스와 플러그인 스냅샷 publish 도구가 정상 응답하는지 확인해 줘.",
      "```",
      "",
      "진행하다 막히는 단계가 있으면 오류 메시지(비밀값 제외)만 그대로 붙여 넣어 주세요!",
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
