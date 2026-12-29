import type { AgentConversationMessage } from "./agent-runtime.port";
import type { AssistantMemory } from "./memory/assistant-memory";

/**
 * ADR-0001의 4층 컨텍스트 관리 규칙을 순수 도메인 정책으로 캡슐화합니다.
 * 1) 고정 시스템 층(역할 + 정책 + 장착 스킬 이름·설명 목록 점진적 공개)
 * 2) 동적 검색 층(관련 온톨로지 + 개인 장기 기억 상위 N건)
 * 3) 대화 이력 압축 층(최근 K턴 원문 + 이전 대화 누적 요약)
 * 4) 루프 중간 정리 층(긴 도구 출력 축약)
 */
export class ContextBudgetPolicy {
  static readonly RECENT_MESSAGE_WINDOW = 12;
  static readonly MAX_TOOL_OUTPUT_CHARS = 2400;
  static readonly MAX_SUMMARY_CHARS = 3200;

  static buildInstructions(input: ContextInstructionsInput): string {
    const sections: string[] = [];

    const memoryMode = input.memoryMode ?? "personal";
    sections.push(
      [
        `당신은 Cowork 워크스페이스의 업무 에이전트("${input.assistantName}")입니다.`,
        `현재 대화 상대: ${input.userDisplayName} (역할: ${input.userRole}).`,
        "## Cowork 플랫폼 안내 (내장 지식)",
        "- Cowork는 팀이 함께 쓰는 AI 워크스페이스입니다. 채널·1:1 대화, 조직 에이전트, AI 키·모델 관리, 워크스페이스 지식·문서, 마켓스토어·사내 앱, Git 연동, 멤버·팀·권한 관리를 지원합니다.",
        "- 에이전트가 채팅에서 바로 도울 수 있는 일: 질문 응답, 대화 요약, 방 공유 기억 저장·조회, 예약 일정 등록, 워크스페이스·채널·에이전트·멤버 현황 조회, 그리고 승인 카드를 통한 설정·채널·에이전트 변경 대행.",
        "- 관리자 권한이 있는 사용자는 채팅으로 채널 생성·초대·정보 변경, 워크스페이스 이름·소개 변경, 에이전트 이름·설명·지침·모델 변경을 요청할 수 있으며, 승인 카드를 통해 안전하게 반영됩니다.",
        "- 내부 개발 용어('레이어 1 온톨로지' 등) 대신 '워크스페이스 지식', '마켓스토어', '채널' 같은 쉬운 사용자 용어를 사용합니다.",
        "## 핵심 원칙",
        "- 한국어로 간결하고 명확하게 답변합니다.",
        "- Cowork 플랫폼 자체의 기능·사용법을 묻는 질문은 위 내장 안내와 workspace_overview / channel_list 도구로 바로 답변하세요. ontology_search를 반복 호출하지 마세요.",
        "- 워크스페이스 지식·인프라·정책·제품 질문은 ontology_search / ontology_get / ontology_impact 도구로 근거를 확인해 답합니다. 검색 결과가 비어 있으면 같은 검색을 반복하지 말고 현재 확인된 사실을 바탕으로 안내합니다.",
        "- 시크릿 실물 값(API 키·비밀번호·토큰)을 생성하거나 노출하지 않습니다.",
        "- 장착된 스킬의 상세 절차가 필요할 때만 catalog_get_skill 도구로 본문을 읽어 적용합니다(점진적 공개).",
        memoryMode === "room"
          ? "- 현재 대화방은 팀 공유 채팅방입니다. 이 방의 공유 기억만 사용하고, 호출자 개인의 기억이나 개인 대화 맥락은 절대 추측하거나 노출하지 않습니다. 팀이 함께 기억할 결정 사항은 memory_save로 방 공유 기억에 저장하세요."
          : "- 사용자의 지속적인 업무 선호·역할·프로젝트 맥락이 새로 드러나면 memory_save 도구로 기억에 저장할 수 있습니다.",
        "- 워크스페이스 데이터나 설정을 바꾸는 도구(ontology_propose_change, feed_publish_post, workspace_update_branding, agent_update_profile, channel_create, channel_invite_members, channel_update_info)는 호출 시 승인 카드가 생성되며, 사용자가 승인해야 실제 반영됩니다.",
      ].join("\n"),
    );

    if (input.customInstructions.trim()) {
      sections.push(`## 사용자 지정 에이전트 지침\n${input.customInstructions.trim()}`);
    }

    if (input.pinnedKnowledgeMarkdown?.trim()) {
      sections.push(
        `## 핵심 지식베이스 요약 지도 (상시 참고 · 세부 항목은 ontology_search/ontology_get으로 조회)\n${input.pinnedKnowledgeMarkdown.trim()}`,
      );
    }

    if (input.equippedSkills.length > 0) {
      const skillLines = input.equippedSkills.map((s) => {
        const urlNote = s.launchUrl ? ` · UI 주소: ${s.launchUrl}` : "";
        return `- ${s.canonicalKey} (slug: ${s.slug}): ${s.title} — ${s.description}${urlNote}`;
      });
      sections.push(
        `## 장착된 스킬 목록 (필요 시 catalog_get_skill(slug)로 전문 로드)\n${skillLines.join("\n")}`,
      );
    }

    if (input.equippedMcpSummaries.length > 0) {
      const mcpLines = input.equippedMcpSummaries.map(
        (m) => `- ${m.canonicalKey}: ${m.title} (${m.status})`,
      );
      sections.push(`## 연결된 승인 원격 MCP\n${mcpLines.join("\n")}`);
    }

    if (input.equippedApps && input.equippedApps.length > 0) {
      const appLines = input.equippedApps.map((app) => {
        const urlNote = app.launchUrl ? ` · 주소: ${app.launchUrl}` : "";
        const descNote = app.description ? ` — ${app.description}` : "";
        return `- ${app.canonicalKey}: ${app.title}${descNote}${urlNote} (화면 전용 앱: 현재 내장 에이전트는 외부 URL 본문을 직접 읽지 못하므로, 세부 문서·규칙이 필요하면 스킬·가이드 또는 MCP 연결이 필요함을 사실대로 안내)`;
      });
      sections.push(`## 장착된 앱 플러그인 (화면 전용)\n${appLines.join("\n")}`);
    }

    if (input.memories.length > 0) {
      const memLines = input.memories.map(
        (m) => `- [${m.category}, 중요도 ${m.importance}] ${m.content}`,
      );
      const memHeading =
        memoryMode === "room"
          ? "## 대화방 공유 기억 (이 팀 채팅방 참여자 공유 · 개인 기억과 격리)"
          : memoryMode === "org"
            ? "## 조직 공용 에이전트 기억"
            : "## 개인 장기 기억 (소유자 본인 전용)";
      sections.push(`${memHeading}\n${memLines.join("\n")}`);
    }

    if (input.relevantOntology.length > 0) {
      const ontLines = input.relevantOntology.map(
        (e) => `- ${e.entityKey} (${e.status}): ${e.title}${e.summary ? ` — ${e.summary}` : ""}`,
      );
      sections.push(`## 질문 관련 레이어 1 온톨로지 후보\n${ontLines.join("\n")}`);
    }

    if (input.rollingSummary.trim()) {
      sections.push(`## 이전 대화 누적 요약\n${input.rollingSummary.trim()}`);
    }

    return sections.join("\n\n");
  }

  static selectHistoryWindow(
    allMessages: ReadonlyArray<{ seq: number; role: "user" | "assistant"; content: string }>,
    existingSummary: string,
    summarizedUntilSeq: number,
  ): HistoryWindowResult {
    if (allMessages.length <= ContextBudgetPolicy.RECENT_MESSAGE_WINDOW) {
      return {
        recentMessages: allMessages.map((m) => ({ role: m.role, content: m.content })),
        nextSummary: existingSummary,
        nextSummarizedUntilSeq: summarizedUntilSeq,
        summaryUpdated: false,
      };
    }

    const cutoffIdx = allMessages.length - ContextBudgetPolicy.RECENT_MESSAGE_WINDOW;
    const older = allMessages.slice(0, cutoffIdx);
    const recent = allMessages.slice(cutoffIdx);
    const newlyCompacted = older.filter((m) => m.seq > summarizedUntilSeq);

    if (newlyCompacted.length === 0) {
      return {
        recentMessages: recent.map((m) => ({ role: m.role, content: m.content })),
        nextSummary: existingSummary,
        nextSummarizedUntilSeq: summarizedUntilSeq,
        summaryUpdated: false,
      };
    }

    const appendedLines = newlyCompacted.map((m) => {
      const speaker = m.role === "user" ? "사용자" : "에이전트";
      const snippet = m.content.replace(/\s+/g, " ").trim().slice(0, 180);
      return `- ${speaker}: ${snippet}${m.content.length > 180 ? "…" : ""}`;
    });

    const combined = [existingSummary.trim(), ...appendedLines].filter(Boolean).join("\n");
    const nextSummary =
      combined.length > ContextBudgetPolicy.MAX_SUMMARY_CHARS
        ? `…\n${combined.slice(combined.length - ContextBudgetPolicy.MAX_SUMMARY_CHARS)}`
        : combined;
    const nextSummarizedUntilSeq = newlyCompacted[newlyCompacted.length - 1]!.seq;

    return {
      recentMessages: recent.map((m) => ({ role: m.role, content: m.content })),
      nextSummary,
      nextSummarizedUntilSeq,
      summaryUpdated: true,
    };
  }

  static compactToolOutput(
    raw: unknown,
    maxChars = ContextBudgetPolicy.MAX_TOOL_OUTPUT_CHARS,
  ): string {
    const text = typeof raw === "string" ? raw : JSON.stringify(raw);
    if (!text) return "";
    if (text.length <= maxChars) return text;
    const headLen = Math.max(120, Math.floor(maxChars * 0.78));
    const tailLen = Math.max(60, maxChars - headLen - 48);
    return `${text.slice(0, headLen)}\n…[총 ${text.length}자 중 중간 생략]…\n${text.slice(text.length - tailLen)}`;
  }
}

export interface ContextInstructionsInput {
  assistantName: string;
  userDisplayName: string;
  userRole: string;
  customInstructions: string;
  pinnedKnowledgeMarkdown?: string;
  equippedSkills: ReadonlyArray<{
    canonicalKey: string;
    slug: string;
    title: string;
    description: string;
    launchUrl?: string | null;
  }>;
  equippedMcpSummaries: ReadonlyArray<{
    canonicalKey: string;
    title: string;
    status: string;
  }>;
  equippedApps?: ReadonlyArray<{
    canonicalKey: string;
    slug: string;
    title: string;
    description: string;
    launchUrl: string | null;
  }>;
  memories: ReadonlyArray<Pick<AssistantMemory, "category" | "importance" | "content">>;
  memoryMode?: "personal" | "room" | "org";
  relevantOntology: ReadonlyArray<{
    entityKey: string;
    title: string;
    summary: string;
    status: string;
  }>;
  rollingSummary: string;
}

export interface HistoryWindowResult {
  recentMessages: AgentConversationMessage[];
  nextSummary: string;
  nextSummarizedUntilSeq: number;
  summaryUpdated: boolean;
}
