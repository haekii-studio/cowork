import type { SessionRevokeReason, UserSession } from "./user-session";

export interface UserSessionRepository {
  findById(id: string): Promise<UserSession | null>;
  listActiveByUserId(userId: string, now: Date): Promise<UserSession[]>;
  findActiveByUserAndDevice(
    userId: string,
    deviceId: string,
    now: Date,
  ): Promise<UserSession | null>;
  countActiveByUserIds(userIds: ReadonlyArray<string>, now: Date): Promise<Map<string, number>>;
  save(session: UserSession): Promise<void>;
  touchLastSeen(sessionId: string, ipAddress: string | null, now: Date): Promise<void>;
  revokeAllByUserId(
    userId: string,
    reason: SessionRevokeReason,
    now: Date,
    exceptSessionId?: string,
  ): Promise<string[]>;
}

export const USER_SESSION_REPOSITORY_TOKEN = Symbol("USER_SESSION_REPOSITORY");
