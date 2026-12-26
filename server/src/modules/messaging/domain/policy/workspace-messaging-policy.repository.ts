import type { WorkspaceMessagingPolicy } from "./workspace-messaging-policy";

export interface WorkspaceMessagingPolicyRepository {
  findSingleton(): Promise<WorkspaceMessagingPolicy | null>;
  save(policy: WorkspaceMessagingPolicy): Promise<void>;
  getCurrentMonthUsageUsd(monthStartUtc: Date): Promise<number>;
}

export const WORKSPACE_MESSAGING_POLICY_REPOSITORY = Symbol(
  "WORKSPACE_MESSAGING_POLICY_REPOSITORY",
);
