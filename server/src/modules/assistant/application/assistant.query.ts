import type {
  AssistantApprovalView,
  AssistantMemoryView,
  AssistantMessageView,
  AssistantThreadDetailView,
  AssistantThreadSummaryView,
  LlmProviderView,
} from "./assistant.views";

export interface AssistantQuery {
  listLlmProviders(): Promise<LlmProviderView[]>;
  listThreadsByOwner(ownerUserId: string, limit: number): Promise<AssistantThreadSummaryView[]>;
  getThreadDetailByOwner(
    threadId: string,
    ownerUserId: string,
  ): Promise<AssistantThreadDetailView | null>;
  listMemoriesByOwner(ownerUserId: string, limit: number): Promise<AssistantMemoryView[]>;
  listMessagesByThread(threadId: string): Promise<AssistantMessageView[]>;
  listApprovalsByThread(threadId: string, ownerUserId: string): Promise<AssistantApprovalView[]>;
}

export const ASSISTANT_QUERY = Symbol("ASSISTANT_QUERY");
