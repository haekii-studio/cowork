import type { PushSubscription } from "./push-subscription";

export interface PushSubscriptionRepository {
  findByIdForUser(id: string, userId: string): Promise<PushSubscription | null>;
  findByEndpoint(endpoint: string): Promise<PushSubscription | null>;
  listByUser(userId: string): Promise<PushSubscription[]>;
  listActiveByUserIds(userIds: ReadonlyArray<string>): Promise<PushSubscription[]>;
  save(subscription: PushSubscription): Promise<void>;
  upsertByEndpoint(subscription: PushSubscription): Promise<PushSubscription>;
  revokeBySession(userId: string, sessionId: string | null, now: Date): Promise<number>;
}

export const PUSH_SUBSCRIPTION_REPOSITORY_TOKEN = Symbol("PUSH_SUBSCRIPTION_REPOSITORY");
