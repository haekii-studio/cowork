export type LlmProviderType = "openai" | "anthropic" | "google" | "openai_compatible";
export type AssistantScope = "personal" | "team" | "org";
export type AgentEngine = "builtin" | "claude_code" | "codex" | "custom_acp";
export type AgentThinkingLevel = "꺼짐" | "낮음" | "보통" | "높음";
export type AgentInvokeScope = "전체" | "지정 팀" | "초대 방";

export interface AgentCoreConnections {
  knowledge: boolean;
  feed: boolean;
  memory: boolean;
}
export type AssistantEquipmentType = "skill" | "mcp" | "app" | "guide" | "bundle";
export type AssistantPermissionMode = "read_only" | "ask_write" | "auto_allow";
export type AssistantMemoryCategory = "preference" | "fact" | "workflow" | "project";
export type AssistantApprovalStatus = "pending" | "executed" | "rejected" | "failed";

export interface BotRoutineConfig {
  id: string;
  title: string;
  prompt: string;
  schedule: string;
  postToFeed: boolean;
  enabled: boolean;
  lastRunAt: string | null;
}

export interface AssistantToolCallRecord {
  callId: string;
  toolName: string;
  source: "core" | "mcp";
  args: Record<string, unknown>;
  resultPreview: string;
  status: "ok" | "approval_required" | "error";
}

export interface BotSummary {
  id: string;
  publicId?: string;
  scope: AssistantScope;
  ownerUserId: string;
  name: string;
  description: string;
  avatarShape: string;
  avatarColor: string;
  avatarStyle?: "3d" | "2d" | "pixel";
  avatarUrl: string | null;
  avatarDominantColor?: string | null;
  handle: string | null;
  engine: AgentEngine;
  acpEndpoint: string;
  thinkingLevel: AgentThinkingLevel;
  invokeScope: AgentInvokeScope;
  coreConnections: AgentCoreConnections;
  disabledEquipmentKeys: string[];
  isDefault: boolean;
  isSystemAgent?: boolean;
  deletedAt?: string | null;
}

export interface SystemAgentsBundle {
  systemHelper: BotSummary;
  builderHelper: BotSummary;
}

export interface BotExtraTool {
  name: string;
  description: string;
  inputJsonSchema: Record<string, unknown>;
  execute(args: Record<string, unknown>): Promise<unknown>;
}

export interface BotTurnApprovalProposal {
  toolName: string;
  title: string;
  summary: string;
  toolArgs: Record<string, unknown>;
}

export interface BotTurnInput {
  botId: string;
  roomId?: string;
  roomKind?: "dm" | "group" | "bot_dm";
  actor: {
    userId: string;
    email: string;
    displayName: string;
    role: "owner" | "admin" | "member";
  };
  roomContextNote?: string;
  rollingSummary?: string;
  messages: ReadonlyArray<{ role: "user" | "assistant"; content: string }>;
  extraTools?: ReadonlyArray<BotExtraTool>;
  allowWriteApprovals?: boolean;
  onTextDelta?: (text: string) => void;
  onToolCall?: (record: AssistantToolCallRecord) => void;
  onToolResult?: (record: AssistantToolCallRecord) => void;
  onApprovalProposal?: (proposal: BotTurnApprovalProposal) => Promise<string>;
  abortSignal?: AbortSignal;
}

export interface BotTurnResult {
  text: string;
  toolCalls: AssistantToolCallRecord[];
  modelUsed: string;
  billingSource?: "org" | "personal";
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

export interface RoomMemorySummary {
  id: string;
  roomId: string;
  profileId: string | null;
  ownerUserId: string;
  category: AssistantMemoryCategory;
  content: string;
  importance: number;
  createdAt: string;
  updatedAt: string;
}

export interface AssistantFacade {
  countPendingApprovalsForUser(userId: string): Promise<number>;
  ensurePersonalBot(actor: { userId: string; displayName: string }): Promise<BotSummary>;
  ensureSystemAgents(preferredOwnerUserId?: string): Promise<SystemAgentsBundle | null>;
  listAccessibleBots(userId: string): Promise<BotSummary[]>;
  findBotsByIds(
    ids: ReadonlyArray<string>,
    options?: { includeDeleted?: boolean },
  ): Promise<Map<string, BotSummary>>;
  findReadableBot(botId: string, userId: string): Promise<BotSummary | null>;
  listRoomMemories(roomId: string, limit?: number): Promise<RoomMemorySummary[]>;
  createRoomMemory(params: {
    roomId: string;
    ownerUserId: string;
    profileId?: string | null;
    category: AssistantMemoryCategory;
    content: string;
    importance?: number;
  }): Promise<RoomMemorySummary>;
  deleteRoomMemory(roomId: string, memoryId: string): Promise<boolean>;
  updateBotProfile(
    actor: { userId: string; email: string; displayName: string; role: "owner" | "admin" | "member" },
    botId: string,
    patch: {
      name?: string;
      description?: string;
      systemInstructions?: string;
      preferredModel?: string | null;
    },
  ): Promise<BotSummary>;
  summarizeConversation(params: {
    botId: string;
    existingSummary: string;
    messages: ReadonlyArray<{ speaker: string; content: string }>;
    maxChars?: number;
  }): Promise<string>;
  runBotTurn(input: BotTurnInput): Promise<BotTurnResult>;
  executeApprovedCoreTool?(
    actor: {
      userId: string;
      email: string;
      displayName: string;
      role: "owner" | "admin" | "member";
      permissions?: readonly string[];
    },
    toolName: string,
    toolArgs: Record<string, unknown>,
  ): Promise<string | null>;
}

export const ASSISTANT_FACADE_TOKEN = Symbol("ASSISTANT_FACADE");
export const BOT_LIFECYCLE_REGISTRY_TOKEN = Symbol("BOT_LIFECYCLE_REGISTRY");
export const ASSISTANT_TOOL_REGISTRY_TOKEN = Symbol("ASSISTANT_TOOL_REGISTRY");
