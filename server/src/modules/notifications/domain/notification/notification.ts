import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";

export class Notification {
  private static readonly MAX_TITLE_LENGTH = 200;
  private static readonly MAX_BODY_LENGTH = 2000;
  private static readonly MAX_DEEP_LINK_LENGTH = 500;

  readonly id!: string;
  readonly userId!: string;
  readonly appSlug!: string | null;
  readonly title!: string;
  readonly body!: string;
  readonly deepLinkPath!: string | null;
  readonly readAt!: Date | null;
  readonly createdAt!: Date;

  private constructor(data: EntityData<Notification>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    userId: string;
    appSlug: string | null;
    title: string;
    body?: string;
    deepLinkPath?: string | null;
    now: Date;
  }): Notification {
    const title = params.title.trim();
    const body = (params.body ?? "").trim();
    const appSlug = params.appSlug ? params.appSlug.trim().toLowerCase() : null;
    const deepLinkPath = Notification.normalizeDeepLink(params.deepLinkPath);

    if (!title || title.length > Notification.MAX_TITLE_LENGTH) {
      throw new DomainRuleViolation(
        `알림 제목은 1자 이상 ${Notification.MAX_TITLE_LENGTH}자 이하이어야 합니다.`,
        [{ field: "title", message: "올바른 알림 제목을 입력하세요." }],
      );
    }
    if (body.length > Notification.MAX_BODY_LENGTH) {
      throw new DomainRuleViolation(
        `알림 본문은 ${Notification.MAX_BODY_LENGTH}자를 초과할 수 없습니다.`,
        [{ field: "body", message: "알림 본문 길이를 줄여 주세요." }],
      );
    }

    return new Notification({
      id: params.id,
      userId: params.userId,
      appSlug,
      title,
      body,
      deepLinkPath,
      readAt: null,
      createdAt: params.now,
    });
  }

  static reconstitute(data: EntityData<Notification>): Notification {
    return new Notification(data);
  }

  markRead(now: Date): void {
    if (this.readAt !== null) {
      return;
    }
    this.assign({ readAt: now });
  }

  private assign(patch: Partial<EntityData<Notification>>): void {
    Object.assign(this, patch);
  }

  private static normalizeDeepLink(raw?: string | null): string | null {
    if (!raw) return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (trimmed.length > Notification.MAX_DEEP_LINK_LENGTH) {
      throw new DomainRuleViolation(
        `딥링크 경로는 ${Notification.MAX_DEEP_LINK_LENGTH}자를 초과할 수 없습니다.`,
        [{ field: "deepLinkPath", message: "딥링크 길이를 확인하세요." }],
      );
    }
    // 오픈 리다이렉트 방지를 위해 상대 경로(/...)만 허용하고 스킴·프로토콜 상대(//)를 차단한다.
    if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
      throw new DomainRuleViolation("딥링크 경로는 슬래시(/)로 시작하는 상대 경로여야 합니다.", [
        { field: "deepLinkPath", message: "예: /requests/123" },
      ]);
    }
    return trimmed;
  }
}
