import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";

export class PushSubscription {
  static readonly MAX_FAILURE_COUNT = 5;
  private static readonly MAX_ENDPOINT_LENGTH = 2048;
  private static readonly MAX_KEY_LENGTH = 512;
  private static readonly MAX_DEVICE_LABEL_LENGTH = 120;
  private static readonly MAX_ERROR_LENGTH = 500;

  readonly id!: string;
  readonly userId!: string;
  readonly sessionId!: string | null;
  readonly provider!: PushProvider;
  readonly endpoint!: string;
  readonly p256dh!: string | null;
  readonly auth!: string | null;
  readonly deviceLabel!: string;
  readonly status!: PushSubscriptionStatus;
  readonly failureCount!: number;
  readonly lastError!: string | null;
  readonly lastSeenAt!: Date;
  readonly lastPushedAt!: Date | null;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;

  private constructor(data: EntityData<PushSubscription>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    userId: string;
    sessionId?: string | null;
    provider?: PushProvider;
    endpoint: string;
    p256dh?: string | null;
    auth?: string | null;
    deviceLabel?: string;
    now: Date;
  }): PushSubscription {
    const provider: PushProvider = params.provider ?? "web_push";
    const endpoint = PushSubscription.normalizeEndpoint(params.endpoint, provider);
    const { p256dh, auth } = PushSubscription.normalizeKeys(provider, params.p256dh, params.auth);
    const deviceLabel = (params.deviceLabel ?? "")
      .trim()
      .slice(0, PushSubscription.MAX_DEVICE_LABEL_LENGTH);

    return new PushSubscription({
      id: params.id,
      userId: params.userId,
      sessionId: params.sessionId ?? null,
      provider,
      endpoint,
      p256dh,
      auth,
      deviceLabel,
      status: "active",
      failureCount: 0,
      lastError: null,
      lastSeenAt: params.now,
      lastPushedAt: null,
      createdAt: params.now,
      updatedAt: params.now,
    });
  }

  static reconstitute(data: EntityData<PushSubscription>): PushSubscription {
    return new PushSubscription({
      ...data,
      sessionId: data.sessionId ?? null,
      p256dh: data.p256dh ?? null,
      auth: data.auth ?? null,
      deviceLabel: data.deviceLabel ?? "",
      lastError: data.lastError ?? null,
      lastPushedAt: data.lastPushedAt ?? null,
    });
  }

  /**
   * 동일 엔드포인트가 재등록되면 소유자·세션을 갱신하고 만료·폐기 상태도 활성으로 복구합니다.
   */
  refresh(params: {
    userId: string;
    sessionId?: string | null;
    provider?: PushProvider;
    p256dh?: string | null;
    auth?: string | null;
    deviceLabel?: string;
    now: Date;
  }): void {
    const nextProvider: PushProvider = params.provider ?? this.provider;
    const nextP256dh = params.p256dh !== undefined ? params.p256dh : this.p256dh;
    const nextAuth = params.auth !== undefined ? params.auth : this.auth;
    const normalized = PushSubscription.normalizeKeys(nextProvider, nextP256dh, nextAuth);
    const nextDeviceLabel =
      params.deviceLabel !== undefined
        ? params.deviceLabel.trim().slice(0, PushSubscription.MAX_DEVICE_LABEL_LENGTH)
        : this.deviceLabel;

    this.assign({
      userId: params.userId,
      sessionId: params.sessionId ?? null,
      provider: nextProvider,
      p256dh: normalized.p256dh,
      auth: normalized.auth,
      deviceLabel: nextDeviceLabel,
      status: "active",
      failureCount: 0,
      lastError: null,
      lastSeenAt: params.now,
      updatedAt: params.now,
    });
  }

  markDelivered(now: Date): void {
    this.assign({
      status: "active",
      failureCount: 0,
      lastError: null,
      lastPushedAt: now,
      updatedAt: now,
    });
  }

  markFailure(error: string, now: Date): void {
    const nextCount = this.failureCount + 1;
    const truncatedError = error.trim().slice(0, PushSubscription.MAX_ERROR_LENGTH) || "발송 실패";
    const nextStatus: PushSubscriptionStatus =
      nextCount >= PushSubscription.MAX_FAILURE_COUNT ? "expired" : this.status;

    this.assign({
      failureCount: nextCount,
      lastError: truncatedError,
      status: nextStatus,
      updatedAt: now,
    });
  }

  markExpired(error: string | null, now: Date): void {
    const truncatedError = error ? error.trim().slice(0, PushSubscription.MAX_ERROR_LENGTH) : null;
    this.assign({
      status: "expired",
      lastError: truncatedError,
      updatedAt: now,
    });
  }

  revoke(now: Date): void {
    this.assign({
      status: "revoked",
      updatedAt: now,
    });
  }

  isDeliverableWebPush(): boolean {
    return (
      this.provider === "web_push" &&
      this.status === "active" &&
      Boolean(this.p256dh && this.auth)
    );
  }

  /**
   * 별도 스키마 컬럼 없이 푸시 프로바이더와 기기 라벨로 모바일(워치 미러링 포함) 구독을 판별합니다.
   */
  isMobileDevice(): boolean {
    if (this.provider === "fcm" || this.provider === "apns") {
      return true;
    }
    const label = this.deviceLabel.toLowerCase();
    return (
      label.includes("android") ||
      label.includes("ios") ||
      label.includes("iphone") ||
      label.includes("ipad")
    );
  }

  private assign(patch: Partial<EntityData<PushSubscription>>): void {
    Object.assign(this, patch);
  }

  private static normalizeEndpoint(raw: string, provider: PushProvider): string {
    const endpoint = raw.trim();
    if (!endpoint || endpoint.length > PushSubscription.MAX_ENDPOINT_LENGTH) {
      throw new DomainRuleViolation(
        `푸시 엔드포인트는 1자 이상 ${PushSubscription.MAX_ENDPOINT_LENGTH}자 이하이어야 합니다.`,
        [{ field: "endpoint", message: "올바른 푸시 엔드포인트를 입력하세요." }],
      );
    }
    if (provider === "web_push") {
      let parsed: URL;
      try {
        parsed = new URL(endpoint);
      } catch {
        throw new DomainRuleViolation("Web Push 엔드포인트는 올바른 HTTPS URL이어야 합니다.", [
          { field: "endpoint", message: "https:// 형식의 푸시 엔드포인트를 입력하세요." },
        ]);
      }
      if (parsed.protocol !== "https:") {
        throw new DomainRuleViolation("Web Push 엔드포인트는 HTTPS URL만 허용됩니다.", [
          { field: "endpoint", message: "https:// 형식의 푸시 엔드포인트를 입력하세요." },
        ]);
      }
      if (parsed.username || parsed.password) {
        throw new DomainRuleViolation("인증 정보가 포함된 푸시 엔드포인트는 허용되지 않습니다.", [
          { field: "endpoint", message: "사용자명·비밀번호 없는 URL을 입력하세요." },
        ]);
      }
    }
    return endpoint;
  }

  private static normalizeKeys(
    provider: PushProvider,
    rawP256dh?: string | null,
    rawAuth?: string | null,
  ): { p256dh: string | null; auth: string | null } {
    const p256dh = rawP256dh?.trim() || null;
    const auth = rawAuth?.trim() || null;

    if (provider === "web_push") {
      if (!p256dh || !auth) {
        throw new DomainRuleViolation("Web Push 구독에는 p256dh와 auth 키가 필수입니다.", [
          { field: !p256dh ? "p256dh" : "auth", message: "구독 암호화 키를 입력하세요." },
        ]);
      }
    }

    if (p256dh && p256dh.length > PushSubscription.MAX_KEY_LENGTH) {
      throw new DomainRuleViolation("p256dh 키 길이가 허용 범위를 초과했습니다.", [
        { field: "p256dh", message: "올바른 키 값을 입력하세요." },
      ]);
    }
    if (auth && auth.length > PushSubscription.MAX_KEY_LENGTH) {
      throw new DomainRuleViolation("auth 키 길이가 허용 범위를 초과했습니다.", [
        { field: "auth", message: "올바른 키 값을 입력하세요." },
      ]);
    }

    return { p256dh, auth };
  }
}

export type PushProvider = "web_push" | "fcm" | "apns";
export type PushSubscriptionStatus = "active" | "expired" | "revoked";
