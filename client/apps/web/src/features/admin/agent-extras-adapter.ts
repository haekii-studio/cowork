import type {
  AgentCoreConnections,
  AgentEngine,
  AgentInvokeScope,
  AgentThinkingLevel,
} from "@/shared/api/types";

export type {
  AgentCoreConnections,
  AgentEngine,
  AgentInvokeScope,
  AgentThinkingLevel,
};

export interface AgentExtras {
  handle: string;
  engine: AgentEngine;
  acpEndpoint: string;
  thinkingLevel: AgentThinkingLevel;
  invokeScope: AgentInvokeScope;
  coreConnections: AgentCoreConnections;
  disabledEquipmentKeys: string[];
}

export const AGENT_ENGINE_META: Record<
  AgentEngine,
  { label: string; shortLabel: string; badge?: string; desc: string }
> = {
  builtin: {
    label: "Cowork 기본",
    shortLabel: "Cowork 기본",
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

export interface AgentExtrasSource {
  id: string;
  name: string;
  handle?: string | null;
  engine?: AgentEngine;
  acpEndpoint?: string;
  thinkingLevel?: AgentThinkingLevel;
  invokeScope?: AgentInvokeScope;
  coreConnections?: AgentCoreConnections;
  disabledEquipmentKeys?: string[];
}

/**
 * 에이전트 확장 필드를 서버 응답에서 정규화합니다(미설정 시 기본값 폴백).
 */
export function resolveAgentExtras(source: AgentExtrasSource): AgentExtras {
  const defaults = createDefaultAgentExtras(source.id, source.name);
  const validEngine: AgentEngine =
    source.engine === "claude_code" ||
    source.engine === "codex" ||
    source.engine === "custom_acp"
      ? source.engine
      : "builtin";
  const validThinking: AgentThinkingLevel =
    source.thinkingLevel === "꺼짐" ||
    source.thinkingLevel === "낮음" ||
    source.thinkingLevel === "보통" ||
    source.thinkingLevel === "높음"
      ? source.thinkingLevel
      : "보통";
  const validScope: AgentInvokeScope =
    source.invokeScope === "전체" ||
    source.invokeScope === "지정 팀" ||
    source.invokeScope === "초대 방"
      ? source.invokeScope
      : "전체";
  return {
    handle:
      source.handle && source.handle.trim()
        ? source.handle.trim().startsWith("@")
          ? source.handle.trim()
          : `@${source.handle.trim()}`
        : defaults.handle,
    engine: validEngine,
    acpEndpoint: source.acpEndpoint ?? "",
    thinkingLevel: validThinking,
    invokeScope: validScope,
    coreConnections: {
      knowledge: source.coreConnections?.knowledge ?? true,
      feed: source.coreConnections?.feed ?? true,
      memory: source.coreConnections?.memory ?? true,
    },
    disabledEquipmentKeys: Array.isArray(source.disabledEquipmentKeys)
      ? [...source.disabledEquipmentKeys]
      : [],
  };
}

export function loadAgentExtras(botId: string, fallbackName = ""): AgentExtras {
  return createDefaultAgentExtras(botId, fallbackName);
}

export function saveAgentExtras(_botId: string, _extras: AgentExtras): void {
  // 서버 API(assistant.createBot / assistant.updateBot)로 영속화합니다.
}
