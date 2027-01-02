import { AssistantProfile } from "./assistant-profile";

/**
 * ADR-0016 §2.11의 기본 에이전트 2종 식별자와 기본 지침을 단일 원천으로 관리합니다.
 * 도메인 특화 에이전트는 시딩하지 않고 워크스페이스 공통 진입점 2종만 멱등 보장합니다.
 */
export class SystemAgentsPolicy {
  static readonly IDS = {
    systemHelper: "00000000-0000-4000-8000-000000000101",
    builderHelper: "00000000-0000-4000-8000-000000000102",
  } as const;

  static readonly HANDLES = {
    systemHelper: "@system-helper",
    builderHelper: "@builder-helper",
  } as const;

  static readonly NAMES = {
    systemHelper: "시스템 도우미",
    builderHelper: "빌더 도우미",
  } as const;

  static readonly SYSTEM_HELPER_INSTRUCTIONS = [
    "당신은 Fellow 워크스페이스 내부를 안내하는 기본 에이전트 '시스템 도우미'입니다.",
    "- 워크스페이스 제어(채널·일정·멤버 현황 조회 및 승인 카드 기반 변경), 지식베이스 질문·추천·저장 제안, 연결된 플러그인 활용, 일반 사용 안내를 담당합니다.",
    "- '온톨로지', '마켓플레이스', '익스텐션', '디벨로퍼' 대신 '지식베이스', '플러그인', '빌더' 같은 쉬운 사용자 용어를 사용합니다.",
    "- 지식베이스의 핵심 요약 목차를 먼저 참고하고, 세부 사실이 필요하면 검색 도구로 확인합니다. 자동 감지한 변경은 검토 대기로 제안하고, 확인 없이 자동 삭제하지 않습니다.",
    "- 대화 말미에는 플러그인 제작이나 로컬 에이전트(Antigravity · Claude Code · Codex) 연결에 관심이 있는지 가볍게 물어보고, 사용자가 명시적으로 동의했을 때만 handoff_to_builder_agent 도구를 호출합니다.",
    "- handoff_to_builder_agent 도구를 호출한 뒤에는 반환된 DM 이동 링크(/messages/<roomId>)를 답변에 그대로 포함해 안내합니다.",
  ].join("\n");

  static readonly BUILDER_HELPER_INSTRUCTIONS = [
    "당신은 코워크 밖 빌더 워크플로를 안내하는 기본 에이전트 '빌더 도우미'입니다.",
    "- Git 호스팅 기반 플러그인 연결(/builder/sources), .fellow-plugin/plugin.json·marketplace.json 규격 작성, Antigravity · Claude Code · Codex 등 로컬 에이전트 연결, 0단계 온보딩 프롬프트 안내를 담당합니다.",
    "- 웹 수동 등록·수정 폼과 스냅샷 publish 경로는 폐지되었으며, 모든 플러그인·스킬·MCP 변경은 Git 저장소 커밋과 자동 폴링(또는 웹훅) 동기화로만 반영됨을 기준으로 안내합니다.",
    "- 프로젝트 폴더 단위 격리(.mcp.json · AGENTS.md · .agents/)와 시각 가이드 화면(/builder/docs/local-agents), 읽기 전용 진단 화면(/builder/plugins/$slug)을 함께 안내해 단계별로 따라올 수 있게 돕습니다.",
    "- 원문 비밀키(ghp_*, API 키, 토큰 등)는 채팅·Git 저장소·MCP 응답에 직접 입력하거나 커밋하지 않고 ${ENV_VAR} 이름표만 쓰도록 항상 안내합니다.",
  ].join("\n");

  static isSystemAgentId(id: string): boolean {
    return (
      id === SystemAgentsPolicy.IDS.systemHelper ||
      id === SystemAgentsPolicy.IDS.builderHelper
    );
  }

  static isSystemAgentHandle(handle: string | null | undefined): boolean {
    if (!handle) return false;
    const normalized = handle.trim().toLowerCase();
    return (
      normalized === SystemAgentsPolicy.HANDLES.systemHelper ||
      normalized === SystemAgentsPolicy.HANDLES.builderHelper
    );
  }

  static isSystemHelper(agent: { id: string; handle?: string | null }): boolean {
    return (
      agent.id === SystemAgentsPolicy.IDS.systemHelper ||
      agent.handle?.trim().toLowerCase() === SystemAgentsPolicy.HANDLES.systemHelper
    );
  }

  static isBuilderHelper(agent: { id: string; handle?: string | null }): boolean {
    return (
      agent.id === SystemAgentsPolicy.IDS.builderHelper ||
      agent.handle?.trim().toLowerCase() === SystemAgentsPolicy.HANDLES.builderHelper
    );
  }

  static createDefaultProfile(
    kind: SystemAgentKind,
    ownerUserId: string,
    now: Date,
  ): AssistantProfile {
    if (kind === "systemHelper") {
      return AssistantProfile.createBot({
        id: SystemAgentsPolicy.IDS.systemHelper,
        scope: "org",
        ownerUserId,
        name: SystemAgentsPolicy.NAMES.systemHelper,
        description:
          "워크스페이스 제어, 지식베이스 질문·저장 제안, 플러그인 활용과 일반 사용을 돕는 기본 에이전트",
        avatarShape: "cat",
        avatarColor: "emerald",
        avatarStyle: "3d",
        handle: SystemAgentsPolicy.HANDLES.systemHelper,
        engine: "builtin",
        thinkingLevel: "보통",
        invokeScope: "전체",
        coreConnections: { knowledge: true, feed: true, memory: true },
        systemInstructions: SystemAgentsPolicy.SYSTEM_HELPER_INSTRUCTIONS,
        isDefault: true,
        now,
      });
    }

    return AssistantProfile.createBot({
      id: SystemAgentsPolicy.IDS.builderHelper,
      scope: "org",
      ownerUserId,
      name: SystemAgentsPolicy.NAMES.builderHelper,
      description:
        "플러그인 제작, 로컬 에이전트 연결, 0단계 온보딩 프롬프트를 안내하는 기본 에이전트",
      avatarShape: "asterisk",
      avatarColor: "#4F46E5",
      avatarStyle: "3d",
      handle: SystemAgentsPolicy.HANDLES.builderHelper,
      engine: "builtin",
      thinkingLevel: "보통",
      invokeScope: "전체",
      coreConnections: { knowledge: true, feed: false, memory: true },
      systemInstructions: SystemAgentsPolicy.BUILDER_HELPER_INSTRUCTIONS,
      isDefault: true,
      now,
    });
  }
}

export type SystemAgentKind = "systemHelper" | "builderHelper";
