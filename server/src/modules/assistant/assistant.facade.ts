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

export interface AssistantFacade {
  countPendingApprovalsForUser(userId: string): Promise<number>;
}

export const ASSISTANT_FACADE_TOKEN = Symbol("ASSISTANT_FACADE");
