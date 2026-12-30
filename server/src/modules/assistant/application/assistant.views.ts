import type {
  AgentCoreConnections,
  AgentEngine,
  AgentInvokeScope,
  AgentThinkingLevel,
  AssistantApprovalStatus,
  AssistantEquipmentType,
  AssistantMemoryCategory,
  AssistantPermissionMode,
  AssistantScope,
  AssistantToolCallRecord,
  BotRoutineConfig,
  LlmProviderType,
} from "../assistant.facade";

export interface LlmProviderView {
  id: string;
  name: string;
  providerType: LlmProviderType;
  baseUrl: string | null;
  defaultModel: string;
  apiKeyHint: string;
  isDefault: boolean;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DiscoveredLlmModelView {
  id: string;
  label: string;
  ownedBy?: string | null;
  contextWindowTokens?: number | null;
}

export interface LlmProviderModelsView {
  providerId: string | null;
  providerType: LlmProviderType;
  models: DiscoveredLlmModelView[];
  source: "remote" | "fallback";
  errorMessage: string | null;
  fetchedAt: string;
}

export interface AvailableLlmProviderOptionView {
  id: string;
  name: string;
  providerType: LlmProviderType;
  defaultModel: string;
  isDefault: boolean;
}

export interface ActiveLlmStatusView {
  configured: boolean;
  source: "database" | "env" | "none";
  providerId: string | null;
  providerName: string | null;
  providerType: LlmProviderType | null;
  model: string | null;
}

export interface AssistantEquipmentView {
  id: string;
  itemType: AssistantEquipmentType;
  canonicalKey: string;
  slug: string;
  title: string;
  description: string;
  status: string;
  transport: string | null;
  enabled: boolean;
  permissionMode: AssistantPermissionMode;
  createdAt: string;
  updatedAt: string;
}

export interface AssistantProfileView {
  id: string;
  publicId?: string;
  scope: AssistantScope;
  ownerUserId: string;
  name: string;
  description: string;
  avatarShape: string;
  avatarColor: string;
  avatarStyle: "3d" | "2d" | "pixel";
  avatarUrl: string | null;
  avatarDominantColor: string | null;
  handle: string | null;
  engine: AgentEngine;
  acpEndpoint: string;
  thinkingLevel: AgentThinkingLevel;
  invokeScope: AgentInvokeScope;
  coreConnections: AgentCoreConnections;
  disabledEquipmentKeys: string[];
  routines: BotRoutineConfig[];
  isDefault: boolean;
  canEdit: boolean;
  canDelete: boolean;
  systemInstructions: string;
  preferredProviderId: string | null;
  preferredModel: string | null;
  activeLlm: ActiveLlmStatusView;
  availableProviders: AvailableLlmProviderOptionView[];
  equipments: AssistantEquipmentView[];
  pendingApprovalCount: number;
  memoryCount: number;
  updatedAt: string;
}

export interface AssistantMemoryView {
  id: string;
  profileId: string | null;
  category: AssistantMemoryCategory;
  content: string;
  importance: number;
  sourceThreadId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AssistantThreadSummaryView {
  id: string;
  profileId: string;
  title: string;
  lastMessageAt: string;
  createdAt: string;
  pendingApprovalCount: number;
}

export interface AssistantMessageView {
  id: string;
  seq: number;
  role: "user" | "assistant";
  content: string;
  toolCalls: AssistantToolCallRecord[];
  modelUsed: string | null;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  createdAt: string;
}

export interface AssistantApprovalView {
  id: string;
  threadId: string;
  messageId: string | null;
  toolName: string;
  title: string;
  summary: string;
  toolArgs: Record<string, unknown>;
  status: AssistantApprovalStatus;
  resultSummary: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface AssistantThreadDetailView {
  id: string;
  profileId: string;
  title: string;
  rollingSummary: string;
  lastMessageAt: string;
  createdAt: string;
  messages: AssistantMessageView[];
  approvals: AssistantApprovalView[];
}

export interface BotDailyUsageView {
  date: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  messageCount: number;
}

export interface BotModelUsageView {
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  messageCount: number;
}

export interface BotStatsView {
  profileId: string;
  memoryCount: number;
  memoryCapacityMax: number;
  memoryCharsUsed: number;
  memoryCharsMax: number;
  threadCount: number;
  messageCount: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalEstimatedCostUsd: number;
  last30Days: BotDailyUsageView[];
  byModel: BotModelUsageView[];
}

export interface RunRoutineResultView {
  routineId: string;
  output: string;
  feedPostId: string | null;
  ranAt: string;
}

export type ContextBudgetStatus = "ok" | "warning" | "overflow";

export interface ContextBudgetTrackView {
  usedTokens: number;
  budgetTokens: number;
  percent: number;
  status: ContextBudgetStatus;
}

export interface ContextBudgetItemView {
  id: string;
  label: string;
  description: string;
  tokens: number;
  pluginSlug?: string;
  pluginTitle?: string;
  skillSlug?: string;
  serverKey?: string;
  toolCount?: number;
  enabled: boolean;
}

export interface ContextBudgetConnectedPluginView {
  id: string;
  canonicalKey: string;
  slug: string;
  itemType: AssistantEquipmentType;
  title: string;
  description: string;
  enabled: boolean;
  permissionMode: AssistantPermissionMode;
  agentConnectable: boolean;
  skillCount: number;
  mcpServerCount: number;
  mcpToolCount: number;
  skillsTokenEstimate: number;
  mcpToolsTokenEstimate: number;
  totalPreloadTokens: number;
  toolsSyncedAt: string | null;
  hasUi: boolean;
  hasSkill: boolean;
  hasMcp: boolean;
  updatedAt: string;
}

export interface AgentContextBudgetView {
  botId: string;
  modelId: string | null;
  modelLabel: string;
  contextWindowTokens: number;
  contextWindowLabel: string;
  contextWindowSource: "discovered" | "catalog" | "fallback";
  track1: ContextBudgetTrackView;
  track2: ContextBudgetTrackView;
  mcpToolSearchThreshold: number;
  mcpToolSearchActive: boolean;
  skillDescriptionTruncationActive: boolean;
  groups: {
    instructions: {
      totalTokens: number;
      items: ContextBudgetItemView[];
    };
    skills: {
      totalTokens: number;
      items: ContextBudgetItemView[];
    };
    mcpTools: {
      totalTokens: number;
      items: ContextBudgetItemView[];
    };
  };
  connectedPlugins: ContextBudgetConnectedPluginView[];
}
