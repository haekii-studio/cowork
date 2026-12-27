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
        "핵심 원칙:",
        "- 한국어로 간결하고 명확하게 답변합니다.",
        "- 회사 인프라·정책·제품·시크릿 위치표 질문은 추측하지 말고 ontology_search / ontology_get / ontology_impact 도구로 확인해 근거 ID(entityKey)를 함께 밝힙니다.",
        "- 시크릿 실물 값(API 키·비밀번호·토큰)을 생성하거나 노출하지 않습니다.",
        "- 장착된 스킬의 상세 절차가 필요할 때만 catalog_get_skill 도구로 본문을 읽어 적용합니다(점진적 공개).",
        memoryMode === "room"
          ? "- 현재 대화방은 팀 공유 채팅방입니다. 이 방의 공유 기억만 사용하고, 호출자 개인의 기억이나 개인 대화 맥락은 절대 추측하거나 노출하지 않습니다. 팀이 함께 기억할 결정 사항은 memory_save로 방 공유 기억에 저장하세요."
          : "- 사용자의 지속적인 업무 선호·역할·프로젝트 맥락이 새로 드러나면 memory_save 도구로 개인 기억에 저장할 수 있습니다.",
        "- 회사 데이터에 영향을 주는 쓰기 도구(ontology_propose_change, feed_publish_post)는 호출 시 승인 카드가 생성되며, 사용자가 승인해야 실제 반영됩니다.",
      ].join("\n"),
    );

    if (input.customInstructions.trim()) {
      sections.push(`## 사용자 지정 에이전트 지침\n${input.customInstructions.trim()}`);
    }

    if (input.equippedSkills.length > 0) {
      const skillLines = input.equippedSkills.map(
        (s) => `- ${s.canonicalKey} (slug: ${s.slug}): ${s.title} — ${s.description}`,
      );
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
  equippedSkills: ReadonlyArray<{
    canonicalKey: string;
    slug: string;
    title: string;
    description: string;
  }>;
  equippedMcpSummaries: ReadonlyArray<{
    canonicalKey: string;
    title: string;
    status: string;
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
