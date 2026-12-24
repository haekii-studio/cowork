export type AgentEngine = "builtin" | "claude_code" | "codex" | "custom_acp";
export type AgentThinkingLevel = "꺼짐" | "낮음" | "보통" | "높음";
export type AgentInvokeScope = "전체" | "지정 팀" | "초대 방";

export interface AgentCoreConnections {
  knowledge: boolean;
  feed: boolean;
  memory: boolean;
}

export interface AgentExtras {
  handle: string;
  engine: AgentEngine;
  acpEndpoint: string;
  thinkingLevel: AgentThinkingLevel;
  invokeScope: AgentInvokeScope;
  coreConnections: AgentCoreConnections;
  disabledEquipmentKeys: string[];
}

const STORAGE_PREFIX = "coop:agent:extras:";

export const AGENT_ENGINE_META: Record<
  AgentEngine,
  { label: string; shortLabel: string; badge?: string; desc: string }
> = {
  builtin: {
    label: "Co-op 기본",
    shortLabel: "Co-op 기본",
    badge: "내장",
    desc: "등록된 AI 키로 실행해요",
  },
  claude_code: {
    label: "Claude Code · ACP",
    shortLabel: "Claude Code",
    desc: "외부 실행 러너에 연결해요",
  },
  codex: {
    label: "Codex · ACP",
    shortLabel: "Codex",
    desc: "외부 실행 러너에 연결해요",
  },
  custom_acp: {
    label: "커스텀 ACP",
    shortLabel: "커스텀 ACP",
    badge: "Pi · Goose",
    desc: "호환 프로토콜 서버를 직접 지정해요",
  },
};

export function normalizeAgentHandle(raw: string, fallbackId = "agent"): string {
  const cleaned = raw
    .trim()
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (cleaned) return `@${cleaned}`;
  const shortId = fallbackId.replace(/[^a-z0-9]/gi, "").slice(0, 6).toLowerCase() || "agent";
  return `@agent-${shortId}`;
}

export function createDefaultAgentExtras(botId: string, fallbackName = ""): AgentExtras {
  return {
    handle: normalizeAgentHandle(fallbackName, botId),
    engine: "builtin",
    acpEndpoint: "",
    thinkingLevel: "보통",
    invokeScope: "전체",
    coreConnections: {
      knowledge: true,
      feed: true,
      memory: true,
    },
    disabledEquipmentKeys: [],
  };
}

/**
 * ADR-0010 §5 하이브리드 전략에 따른 에이전트 v2 확장 필드 어댑터.
 * 백엔드 컬럼 추가 전까지 핸들 · 외부 ACP 실행 엔진 · 추론 강도 · 호출 범위 · 연결 토글을 브라우저에 저장합니다.
 */
export function loadAgentExtras(botId: string, fallbackName = ""): AgentExtras {
  const defaults = createDefaultAgentExtras(botId, fallbackName);
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${botId}`);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AgentExtras>;
    const validEngine: AgentEngine =
      parsed.engine === "claude_code" ||
      parsed.engine === "codex" ||
      parsed.engine === "custom_acp"
        ? parsed.engine
        : "builtin";
    const validThinking: AgentThinkingLevel =
      parsed.thinkingLevel === "꺼짐" ||
      parsed.thinkingLevel === "낮음" ||
      parsed.thinkingLevel === "보통" ||
      parsed.thinkingLevel === "높음"
        ? parsed.thinkingLevel
        : "보통";
    const validScope: AgentInvokeScope =
      parsed.invokeScope === "전체" ||
      parsed.invokeScope === "지정 팀" ||
      parsed.invokeScope === "초대 방"
        ? parsed.invokeScope
        : "전체";
    return {
      handle:
        typeof parsed.handle === "string" && parsed.handle.trim()
          ? parsed.handle.trim().startsWith("@")
            ? parsed.handle.trim()
            : `@${parsed.handle.trim()}`
          : defaults.handle,
      engine: validEngine,
      acpEndpoint: typeof parsed.acpEndpoint === "string" ? parsed.acpEndpoint : "",
      thinkingLevel: validThinking,
      invokeScope: validScope,
      coreConnections: {
        knowledge:
          typeof parsed.coreConnections?.knowledge === "boolean"
            ? parsed.coreConnections.knowledge
            : true,
        feed:
          typeof parsed.coreConnections?.feed === "boolean"
            ? parsed.coreConnections.feed
            : true,
        memory:
          typeof parsed.coreConnections?.memory === "boolean"
            ? parsed.coreConnections.memory
            : true,
      },
      disabledEquipmentKeys: Array.isArray(parsed.disabledEquipmentKeys)
        ? parsed.disabledEquipmentKeys.filter((k): k is string => typeof k === "string")
        : [],
    };
  } catch {
    return defaults;
  }
}

export function saveAgentExtras(botId: string, extras: AgentExtras): void {
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${botId}`, JSON.stringify(extras));
  } catch {
    // 저장소 제한 환경에서는 조용히 무시합니다.
  }
}
