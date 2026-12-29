import type {
  AssistantEquipmentType,
  AssistantPermissionMode,
  AssistantScope,
  AssistantToolCallRecord,
} from "../assistant.facade";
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
  inputTokens?: number;
  outputTokens?: number;
  estimatedCostUsd?: number;
  createdAt: Date;
}

export interface StoredAssistantEquipment {
  id: string;
  profileId: string;
  itemType: AssistantEquipmentType;
  canonicalKey: string;
  enabled: boolean;
  permissionMode: AssistantPermissionMode;
  createdAt: Date;
  updatedAt: Date;
}

export interface AssistantRepository {
  findPersonalProfileByOwner(ownerUserId: string): Promise<AssistantProfile | null>;
  findProfileById(profileId: string): Promise<AssistantProfile | null>;
  findProfilesByIds(
    profileIds: ReadonlyArray<string>,
    options?: { includeDeleted?: boolean },
  ): Promise<AssistantProfile[]>;
  listAccessibleProfiles(userId: string): Promise<AssistantProfile[]>;
  listOrgProfiles(): Promise<AssistantProfile[]>;
  saveProfile(profile: AssistantProfile): Promise<void>;
  ensureSystemProfileIfMissing?(
    profile: AssistantProfile,
  ): Promise<{ profile: AssistantProfile; created: boolean }>;

  listEquipments(profileId: string): Promise<StoredAssistantEquipment[]>;
  listEquipmentsByCanonicalKey(canonicalKey: string): Promise<StoredAssistantEquipment[]>;
  listEquipmentsByProfileIds(
    profileIds: ReadonlyArray<string>,
  ): Promise<Map<string, StoredAssistantEquipment[]>>;
  upsertEquipment(params: {
    id: string;
    profileId: string;
    itemType: AssistantEquipmentType;
    canonicalKey: string;
    enabled?: boolean;
    permissionMode?: AssistantPermissionMode;
    now: Date;
  }): Promise<void>;
  removeEquipment(profileId: string, canonicalKey: string): Promise<boolean>;

  findMemoryById(memoryId: string): Promise<AssistantMemory | null>;
  listPersonalMemories(ownerUserId: string, limit: number): Promise<AssistantMemory[]>;
  listMemoriesByProfile(params: {
    profileId: string;
    scope: AssistantScope;
    ownerUserId: string;
    includeLegacyUnscoped?: boolean;
    limit: number;
  }): Promise<AssistantMemory[]>;
  countMemoriesByProfiles(params: {
    profiles: ReadonlyArray<{
      id: string;
      scope: AssistantScope;
      includeLegacyUnscoped?: boolean;
    }>;
    ownerUserId: string;
  }): Promise<Map<string, number>>;
  searchPersonalMemories(
    ownerUserId: string,
    query: string,
    limit: number,
  ): Promise<AssistantMemory[]>;
  searchMemoriesByProfile(params: {
    profileId: string;
    scope: AssistantScope;
    ownerUserId: string;
    includeLegacyUnscoped?: boolean;
    query: string;
    limit: number;
  }): Promise<AssistantMemory[]>;
  listRoomMemories(roomId: string, limit: number): Promise<AssistantMemory[]>;
  searchRoomMemories(roomId: string, query: string, limit: number): Promise<AssistantMemory[]>;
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
