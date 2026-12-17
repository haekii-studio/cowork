import type { AssistantEquipmentType, AssistantToolCallRecord } from "../assistant.facade";
import type { AssistantMemory } from "./memory/assistant-memory";
import type { AssistantProfile } from "./profile/assistant-profile";
import type { AssistantApproval } from "./thread/assistant-approval";
import type { AssistantThread } from "./thread/assistant-thread";

export interface StoredAssistantMessage {
  id: string;
  threadId: string;
  seq: number;
  role: "user" | "assistant";
  content: string;
  toolCalls: AssistantToolCallRecord[];
  modelUsed: string | null;
  createdAt: Date;
}

export interface StoredAssistantEquipment {
  id: string;
  profileId: string;
  itemType: AssistantEquipmentType;
  canonicalKey: string;
  enabled: boolean;
  createdAt: Date;
}

export interface AssistantRepository {
  findPersonalProfileByOwner(ownerUserId: string): Promise<AssistantProfile | null>;
  saveProfile(profile: AssistantProfile): Promise<void>;

  listEquipments(profileId: string): Promise<StoredAssistantEquipment[]>;
  upsertEquipment(params: {
    id: string;
    profileId: string;
    itemType: AssistantEquipmentType;
    canonicalKey: string;
    now: Date;
  }): Promise<void>;
  removeEquipment(profileId: string, canonicalKey: string): Promise<boolean>;

  findMemoryById(memoryId: string): Promise<AssistantMemory | null>;
  listPersonalMemories(ownerUserId: string, limit: number): Promise<AssistantMemory[]>;
  searchPersonalMemories(
    ownerUserId: string,
    query: string,
    limit: number,
  ): Promise<AssistantMemory[]>;
  saveMemory(memory: AssistantMemory): Promise<void>;

  findThreadById(threadId: string): Promise<AssistantThread | null>;
  saveThread(thread: AssistantThread): Promise<void>;
  listThreadMessages(threadId: string): Promise<StoredAssistantMessage[]>;
  getNextMessageSeq(threadId: string): Promise<number>;
  appendMessage(message: StoredAssistantMessage): Promise<void>;

  findApprovalById(approvalId: string): Promise<AssistantApproval | null>;
  saveApproval(approval: AssistantApproval): Promise<void>;
  countPendingApprovals(ownerUserId: string): Promise<number>;
}

export const ASSISTANT_REPOSITORY = Symbol("ASSISTANT_REPOSITORY");
