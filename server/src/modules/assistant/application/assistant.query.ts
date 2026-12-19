import type { AssistantScope } from "../assistant.facade";
import type {
  AssistantApprovalView,
  AssistantMemoryView,
  AssistantMessageView,
  AssistantThreadDetailView,
  AssistantThreadSummaryView,
  BotStatsView,
  LlmProviderView,
} from "./assistant.views";

export interface AssistantQuery {
  listLlmProviders(): Promise<LlmProviderView[]>;
  listThreadsByOwner(
    ownerUserId: string,
    limit: number,
    profileId?: string,
  ): Promise<AssistantThreadSummaryView[]>;
  getThreadDetailByOwner(
    threadId: string,
    ownerUserId: string,
  ): Promise<AssistantThreadDetailView | null>;
  listMemoriesByOwner(ownerUserId: string, limit: number): Promise<AssistantMemoryView[]>;
  listMemoriesByProfile(params: {
    profileId: string;
    scope: AssistantScope;
    ownerUserId: string;
    includeLegacyUnscoped?: boolean;
    limit: number;
  }): Promise<AssistantMemoryView[]>;
  listMessagesByThread(threadId: string): Promise<AssistantMessageView[]>;
  listApprovalsByThread(threadId: string, ownerUserId: string): Promise<AssistantApprovalView[]>;
  getBotStats(params: {
    profileId: string;
    scope: AssistantScope;
    ownerUserId: string;
    includeLegacyUnscoped?: boolean;
    now: Date;
    windowDays: number;
  }): Promise<BotStatsView>;
}

export const ASSISTANT_QUERY = Symbol("ASSISTANT_QUERY");
