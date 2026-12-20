import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { DeviceType } from "./device-agent.policy";

/**
 * 사용자의 로그인된 단일 기기 세션을 표현하는 도메인 엔티티입니다.
 * 개인당 최대 5대 기기 제한, 기기 추적, 원격 로그아웃 정책의 기준이 됩니다.
 */
export class UserSession {
  static readonly MAX_ACTIVE_DEVICES = 5;
  static readonly LAST_SEEN_THROTTLE_MS = 5 * 60 * 1000;
  private static readonly MAX_DEVICE_NAME_LENGTH = 80;

  readonly id!: string;
  readonly userId!: string;
  readonly deviceId!: string;
  readonly deviceName!: string;
  readonly deviceType!: DeviceType;
  readonly os!: string;
  readonly browser!: string;
  readonly userAgent!: string;
  readonly ipAddress!: string | null;
  readonly createdAt!: Date;
  readonly lastSeenAt!: Date;
  readonly expiresAt!: Date;
  readonly revokedAt!: Date | null;
  readonly revokeReason!: SessionRevokeReason | null;

  private constructor(data: EntityData<UserSession>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    userId: string;
    deviceId: string;
    deviceName: string;
    deviceType: DeviceType;
    os: string;
    browser: string;
    userAgent: string;
    ipAddress: string | null;
    expiresAt: Date;
    now: Date;
  }): UserSession {
    const deviceId = params.deviceId.trim();
    if (!deviceId || deviceId.length > 128) {
      throw new DomainRuleViolation("기기 식별자가 올바르지 않습니다.");
    }
    const deviceName = params.deviceName.trim().slice(0, UserSession.MAX_DEVICE_NAME_LENGTH);
    if (!deviceName) {
      throw new DomainRuleViolation("기기 이름이 비어 있습니다.");
    }
    if (params.expiresAt.getTime() <= params.now.getTime()) {
      throw new DomainRuleViolation("세션 만료 시각은 현재보다 이후여야 합니다.");
    }
    return new UserSession({
      id: params.id,
      userId: params.userId,
      deviceId,
      deviceName,
      deviceType: params.deviceType,
      os: params.os.trim().slice(0, 60),
      browser: params.browser.trim().slice(0, 60),
      userAgent: params.userAgent.trim().slice(0, 512),
      ipAddress: params.ipAddress?.trim().slice(0, 64) || null,
      createdAt: params.now,
      lastSeenAt: params.now,
      expiresAt: params.expiresAt,
      revokedAt: null,
      revokeReason: null,
    });
  }

  static reconstitute(row: EntityData<UserSession>): UserSession {
    return new UserSession({
      ...row,
      ipAddress: row.ipAddress ?? null,
      revokedAt: row.revokedAt ?? null,
      revokeReason: row.revokeReason ?? null,
    });
  }

  isUsable(now: Date): boolean {
    return this.revokedAt === null && this.expiresAt.getTime() > now.getTime();
  }

  shouldTouchLastSeen(now: Date): boolean {
    return now.getTime() - this.lastSeenAt.getTime() >= UserSession.LAST_SEEN_THROTTLE_MS;
  }

  touch(ipAddress: string | null, now: Date): void {
    this.assign({
      lastSeenAt: now,
      ipAddress: ipAddress?.trim().slice(0, 64) || this.ipAddress,
    });
  }

  rename(nextName: string): void {
    const trimmed = nextName.trim();
    if (!trimmed || trimmed.length > UserSession.MAX_DEVICE_NAME_LENGTH) {
      throw new DomainRuleViolation(
        `기기 이름은 1~${UserSession.MAX_DEVICE_NAME_LENGTH}자 사이여야 합니다.`,
        [{ field: "deviceName", message: "유효한 기기 이름을 입력하세요." }],
      );
    }
    this.assign({ deviceName: trimmed });
  }

  revoke(reason: SessionRevokeReason, now: Date): void {
    if (this.revokedAt !== null) return;
    this.assign({
      revokedAt: now,
      revokeReason: reason,
    });
  }

  private assign(patch: Partial<EntityData<UserSession>>): void {
    Object.assign(this, patch);
  }
}

export type SessionRevokeReason =
  | "logout"
  | "user_revoked"
  | "admin_revoked"
  | "device_limit"
  | "user_deactivated"
  | "replaced";
