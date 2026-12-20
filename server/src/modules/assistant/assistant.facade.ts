export type LlmProviderType = "openai" | "anthropic" | "google" | "openai_compatible";
export type AssistantScope = "personal" | "team" | "org";
export type AssistantEquipmentType = "skill" | "mcp";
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
  scope: AssistantScope;
  ownerUserId: string;
  name: string;
  description: string;
  avatarShape: string;
  avatarColor: string;
  avatarUrl: string | null;
  isDefault: boolean;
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
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

export interface AssistantFacade {
  countPendingApprovalsForUser(userId: string): Promise<number>;
  ensurePersonalBot(actor: { userId: string; displayName: string }): Promise<BotSummary>;
  listAccessibleBots(userId: string): Promise<BotSummary[]>;
  findBotsByIds(ids: ReadonlyArray<string>): Promise<Map<string, BotSummary>>;
  findReadableBot(botId: string, userId: string): Promise<BotSummary | null>;
  runBotTurn(input: BotTurnInput): Promise<BotTurnResult>;
}

export const ASSISTANT_FACADE_TOKEN = Symbol("ASSISTANT_FACADE");
