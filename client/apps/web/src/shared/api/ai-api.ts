import {
  buildAuthHeaders,
  getFetchCredentials,
  resolveApiUrl,
} from "./host-connection";
import { apiRequest, buildQueryString, ProblemDetailsError, type ProblemDetailsPayload } from "./http";
import type {
  AgentContextBudgetView,
  AgentCoreConnections,
  AgentEngine,
  AgentInvokeScope,
  AgentThinkingLevel,
  AssistantApprovalView,
  AssistantEquipmentType,
  AssistantMemoryCategory,
  AssistantMemoryView,
  AssistantMessageView,
  AssistantProfileView,
  AssistantThreadDetailView,
  AssistantThreadSummaryView,
  AssistantToolCallRecord,
  BotRoutineConfig,
  BotStatsView,
  LlmProviderModelsView,
  LlmProviderType,
  LlmProviderView,
  PluginPermissionMode,
  RunRoutineResultView,
} from "./types";

/** LLM 공급자 및 에이전트(어시스턴트) API 묶음입니다. */
export const llmProvidersApi = {
  list: () => apiRequest<LlmProviderView[]>("/api/v1/admin/llm-providers"),
  listModels: (id: string, options?: { refresh?: boolean }) =>
    apiRequest<LlmProviderModelsView>(
      `/api/v1/admin/llm-providers/${encodeURIComponent(id)}/models${
        options?.refresh ? "?refresh=1" : ""
      }`,
    ),
  discoverModels: (payload: {
    providerType: LlmProviderType;
    apiKey: string;
    baseUrl?: string | null;
  }) =>
    apiRequest<LlmProviderModelsView>("/api/v1/admin/llm-providers/discover-models", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  create: (payload: {
    name: string;
    providerType: LlmProviderType;
    baseUrl?: string | null;
    defaultModel: string;
    apiKey: string;
    isDefault?: boolean;
    enabled?: boolean;
  }) =>
    apiRequest<LlmProviderView>("/api/v1/admin/llm-providers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  update: (
    id: string,
    payload: {
      name?: string;
      baseUrl?: string | null;
      defaultModel?: string;
      apiKey?: string;
      isDefault?: boolean;
      enabled?: boolean;
    },
  ) =>
    apiRequest<LlmProviderView>(`/api/v1/admin/llm-providers/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  remove: (id: string) =>
    apiRequest<void>(`/api/v1/admin/llm-providers/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
};

export const assistantApi = {
  listBots: () => apiRequest<AssistantProfileView[]>("/api/v1/assistant/bots"),
  getBot: (botId: string) =>
    apiRequest<AssistantProfileView>(`/api/v1/assistant/bots/${encodeURIComponent(botId)}`),
  createBot: (payload: {
    scope?: "personal" | "org";
    name: string;
    description?: string;
    avatarShape?: string;
    avatarColor?: string;
    avatarStyle?: "3d" | "2d" | "pixel";
    avatarUrl?: string | null;
    avatarDominantColor?: string | null;
    handle?: string | null;
    engine?: AgentEngine;
    acpEndpoint?: string;
    thinkingLevel?: AgentThinkingLevel;
    invokeScope?: AgentInvokeScope;
    coreConnections?: Partial<AgentCoreConnections>;
    disabledEquipmentKeys?: string[];
    systemInstructions?: string;
    preferredProviderId?: string | null;
    preferredModel?: string | null;
    routines?: BotRoutineConfig[];
  }) =>
    apiRequest<AssistantProfileView>("/api/v1/assistant/bots", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateBot: (
    botId: string,
    payload: {
      name?: string;
      description?: string;
      avatarShape?: string;
      avatarColor?: string;
      avatarStyle?: "3d" | "2d" | "pixel";
      avatarUrl?: string | null;
      avatarDominantColor?: string | null;
      handle?: string | null;
      engine?: AgentEngine;
      acpEndpoint?: string;
      thinkingLevel?: AgentThinkingLevel;
      invokeScope?: AgentInvokeScope;
      coreConnections?: Partial<AgentCoreConnections>;
      disabledEquipmentKeys?: string[];
      routines?: BotRoutineConfig[];
      systemInstructions?: string;
      preferredProviderId?: string | null;
      preferredModel?: string | null;
    },
  ) =>
    apiRequest<AssistantProfileView>(`/api/v1/assistant/bots/${encodeURIComponent(botId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteBot: (botId: string) =>
    apiRequest<void>(`/api/v1/assistant/bots/${encodeURIComponent(botId)}`, {
      method: "DELETE",
    }),
  equipBot: (
    botId: string,
    payload: {
      itemType: AssistantEquipmentType;
      slug: string;
      permissionMode?: PluginPermissionMode;
    },
  ) =>
    apiRequest<AssistantProfileView>(
      `/api/v1/assistant/bots/${encodeURIComponent(botId)}/equipments`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
  getBotContextBudget: (botId: string) =>
    apiRequest<AgentContextBudgetView>(
      `/api/v1/assistant/bots/${encodeURIComponent(botId)}/context-budget`,
    ),
  unequipBot: (botId: string, canonicalKey: string) =>
    apiRequest<AssistantProfileView>(
      `/api/v1/assistant/bots/${encodeURIComponent(botId)}/equipments/${encodeURIComponent(canonicalKey)}`,
      { method: "DELETE" },
    ),
  listBotMemories: (botId: string) =>
    apiRequest<AssistantMemoryView[]>(
      `/api/v1/assistant/bots/${encodeURIComponent(botId)}/memories`,
    ),
  createBotMemory: (
    botId: string,
    payload: {
      category: AssistantMemoryCategory;
      content: string;
      importance?: number;
    },
  ) =>
    apiRequest<AssistantMemoryView>(
      `/api/v1/assistant/bots/${encodeURIComponent(botId)}/memories`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
  getBotStats: (botId: string) =>
    apiRequest<BotStatsView>(`/api/v1/assistant/bots/${encodeURIComponent(botId)}/stats`),
  runBotRoutine: (botId: string, routineId: string) =>
    apiRequest<RunRoutineResultView>(
      `/api/v1/assistant/bots/${encodeURIComponent(botId)}/routines/${encodeURIComponent(routineId)}/run`,
      { method: "POST" },
    ),
  getProfile: () => apiRequest<AssistantProfileView>("/api/v1/assistant/profile"),
  updateProfile: (payload: {
    name?: string;
    description?: string;
    avatarShape?: string;
    avatarColor?: string;
    avatarUrl?: string | null;
    routines?: BotRoutineConfig[];
    systemInstructions?: string;
    preferredProviderId?: string | null;
    preferredModel?: string | null;
  }) =>
    apiRequest<AssistantProfileView>("/api/v1/assistant/profile", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  equip: (payload: { itemType: AssistantEquipmentType; slug: string }) =>
    apiRequest<AssistantProfileView>("/api/v1/assistant/equipments", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  unequip: (canonicalKey: string) =>
    apiRequest<AssistantProfileView>(
      `/api/v1/assistant/equipments/${encodeURIComponent(canonicalKey)}`,
      { method: "DELETE" },
    ),
  listMemories: () => apiRequest<AssistantMemoryView[]>("/api/v1/assistant/memories"),
  createMemory: (payload: {
    category: AssistantMemoryCategory;
    content: string;
    importance?: number;
  }) =>
    apiRequest<AssistantMemoryView>("/api/v1/assistant/memories", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteMemory: (memoryId: string) =>
    apiRequest<void>(`/api/v1/assistant/memories/${encodeURIComponent(memoryId)}`, {
      method: "DELETE",
    }),
  listThreads: (botId?: string) =>
    apiRequest<AssistantThreadSummaryView[]>(
      `/api/v1/assistant/threads${buildQueryString({ botId })}`,
    ),
  createThread: (payload?: { title?: string; profileId?: string }) =>
    apiRequest<AssistantThreadSummaryView>("/api/v1/assistant/threads", {
      method: "POST",
      body: JSON.stringify(payload ?? {}),
    }),
  getThread: (threadId: string) =>
    apiRequest<AssistantThreadDetailView>(
      `/api/v1/assistant/threads/${encodeURIComponent(threadId)}`,
    ),
  deleteThread: (threadId: string) =>
    apiRequest<void>(`/api/v1/assistant/threads/${encodeURIComponent(threadId)}`, {
      method: "DELETE",
    }),
  decideApproval: (
    approvalId: string,
    payload: { decision: "approve" | "reject"; reason?: string },
  ) =>
    apiRequest<AssistantApprovalView>(
      `/api/v1/assistant/approvals/${encodeURIComponent(approvalId)}/decision`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
  streamMessage: async (
    threadId: string,
    content: string,
    handlers: {
      onUserMessage?: (msg: AssistantMessageView) => void;
      onTextDelta?: (text: string) => void;
      onToolCall?: (record: AssistantToolCallRecord) => void;
      onToolResult?: (record: AssistantToolCallRecord) => void;
      onApprovalRequired?: (approval: AssistantApprovalView) => void;
      onDone?: (payload: {
        threadTitle: string;
        message: AssistantMessageView;
        approvals: AssistantApprovalView[];
        mcpWarnings: Array<{ canonicalKey: string; reason: string }>;
      }) => void;
      onError?: (message: string) => void;
    },
    signal?: AbortSignal,
  ): Promise<void> => {
    const res = await fetch(
      resolveApiUrl(`/api/v1/assistant/threads/${encodeURIComponent(threadId)}/messages/stream`),
      {
        method: "POST",
        headers: buildAuthHeaders({
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        }),
        credentials: getFetchCredentials(),
        body: JSON.stringify({ content }),
        signal,
      },
    );

    if (!res.ok) {
      const ct = res.headers.get("content-type") ?? "";
      const data = ct.includes("json") ? ((await res.json()) as unknown) : await res.text();
      if (typeof data === "object" && data !== null && "detail" in data) {
        throw new ProblemDetailsError(data as ProblemDetailsPayload);
      }
      throw new ProblemDetailsError({
        title: res.statusText || "Stream Failed",
        status: res.status,
        detail: typeof data === "string" && data ? data : "스트리밍 요청에 실패했습니다.",
        code: "HTTP_ERROR",
      });
    }

    if (!res.body) return;

    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    const dispatchFrame = (frame: string) => {
      const lines = frame.split(/\r?\n/);
      let eventName = "message";
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (dataLines.length === 0) return;
      const raw = dataLines.join("\n");
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return;
      }
      switch (eventName) {
        case "user-message":
          handlers.onUserMessage?.(parsed as AssistantMessageView);
          break;
        case "text-delta":
          handlers.onTextDelta?.(String((parsed as { text?: string }).text ?? ""));
          break;
        case "tool-call":
          handlers.onToolCall?.(parsed as AssistantToolCallRecord);
          break;
        case "tool-result":
          handlers.onToolResult?.(parsed as AssistantToolCallRecord);
          break;
        case "approval-required":
          handlers.onApprovalRequired?.(parsed as AssistantApprovalView);
          break;
        case "done":
          handlers.onDone?.(
            parsed as {
              threadTitle: string;
              message: AssistantMessageView;
              approvals: AssistantApprovalView[];
              mcpWarnings: Array<{ canonicalKey: string; reason: string }>;
            },
          );
          break;
        case "error":
          handlers.onError?.(String((parsed as { message?: string }).message ?? "스트림 오류"));
          break;
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sepIndex = buffer.indexOf("\n\n");
      while (sepIndex !== -1) {
        const frame = buffer.slice(0, sepIndex).trim();
        buffer = buffer.slice(sepIndex + 2);
        if (frame) dispatchFrame(frame);
        sepIndex = buffer.indexOf("\n\n");
      }
    }
    if (buffer.trim()) {
      dispatchFrame(buffer.trim());
    }
  },
};
