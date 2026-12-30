import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import {
  hasActiveDesktopClient,
  isUserActivelyViewingRoom,
  subscribeUserRoomAcknowledged,
} from "../../../../shared/security/presence-tracker";
import { NotificationDeliveryPolicy } from "../../domain/push/notification-delivery.policy";

/**
 * 일반 채팅 Web Push의 발송 주기를 서버에서 제어하는 스케줄러입니다.
 * 2초 버스트 묶음(최대 4초 대기), 10초 쿨다운 후 미확인 Trailing 1회 요약,
 * PC 활성 사용 중 모바일 구독 지연·취소를 조합해 userVisibleOnly 규격을 준수합니다.
 */
@Injectable()
export class ChatPushCoalescer implements OnModuleInit, OnModuleDestroy {
  static readonly BURST_DEBOUNCE_MS = 2_000;
  static readonly MAX_BURST_WAIT_MS = 4_000;
  static readonly ROOM_COOLDOWN_MS = 10_000;
  static readonly MAX_BUFFERED_ITEMS = 20;

  private readonly logger = new Logger(ChatPushCoalescer.name);
  private readonly buffers = new Map<string, RoomPushBuffer>();
  private readonly delayedMobile = new Map<string, DelayedMobilePush>();
  private deliverHandler: CoalescedChatPushDeliverHandler | null = null;
  private unsubscribeAcknowledged: (() => void) | null = null;

  constructor(@Inject(CLOCK_TOKEN) private readonly clock: Clock) {}

  setDeliveryHandler(handler: CoalescedChatPushDeliverHandler): void {
    this.deliverHandler = handler;
  }

  onModuleInit(): void {
    this.unsubscribeAcknowledged?.();
    this.unsubscribeAcknowledged = subscribeUserRoomAcknowledged(({ userId, roomId }) => {
      this.cancelForRoom(userId, roomId);
    });
  }

  onModuleDestroy(): void {
    this.unsubscribeAcknowledged?.();
    this.unsubscribeAcknowledged = null;
    for (const buffer of this.buffers.values()) {
      if (buffer.burstTimer) clearTimeout(buffer.burstTimer);
      if (buffer.cooldownTimer) clearTimeout(buffer.cooldownTimer);
    }
    this.buffers.clear();
    for (const delayed of this.delayedMobile.values()) {
      clearTimeout(delayed.timer);
    }
    this.delayedMobile.clear();
  }

  enqueue(entry: CoalescedChatPushEntry): void {
    const nowMs = this.clock.now().getTime();
    if (isUserActivelyViewingRoom(entry.userId, entry.roomId, nowMs)) {
      return;
    }

    const key = ChatPushCoalescer.buildKey(entry.userId, entry.roomId);
    let buffer = this.buffers.get(key);
    if (!buffer) {
      buffer = {
        items: [],
        firstEnqueuedAtMs: nowMs,
        lastDeliveredAtMs: null,
        burstTimer: null,
        cooldownTimer: null,
        latestContext: entry,
      };
      this.buffers.set(key, buffer);
    }

    if (buffer.items.length === 0) {
      buffer.firstEnqueuedAtMs = nowMs;
    }
    buffer.items.push({ title: entry.title, body: entry.body });
    if (buffer.items.length > ChatPushCoalescer.MAX_BUFFERED_ITEMS) {
      buffer.items.splice(0, buffer.items.length - ChatPushCoalescer.MAX_BUFFERED_ITEMS);
    }
    buffer.latestContext = entry;

    // 쿨다운 중 도착한 메시지는 즉시 발송하지 않고 종료 시점 Trailing 요약으로만 보냅니다.
    if (buffer.cooldownTimer !== null) {
      return;
    }

    if (buffer.burstTimer) {
      clearTimeout(buffer.burstTimer);
    }
    const remainingMaxWait = Math.max(
      0,
      buffer.firstEnqueuedAtMs + ChatPushCoalescer.MAX_BURST_WAIT_MS - nowMs,
    );
    const delayMs = Math.min(ChatPushCoalescer.BURST_DEBOUNCE_MS, remainingMaxWait);
    const timer = setTimeout(() => {
      void this.flushBurst(key);
    }, delayMs);
    timer.unref?.();
    buffer.burstTimer = timer;
  }

  cancelForRoom(userId: string, roomId: string): void {
    const key = ChatPushCoalescer.buildKey(userId, roomId);
    const buffer = this.buffers.get(key);
    if (buffer) {
      if (buffer.burstTimer) clearTimeout(buffer.burstTimer);
      if (buffer.cooldownTimer) clearTimeout(buffer.cooldownTimer);
      this.buffers.delete(key);
    }
    const delayed = this.delayedMobile.get(key);
    if (delayed) {
      clearTimeout(delayed.timer);
      this.delayedMobile.delete(key);
    }
  }

  private async flushBurst(key: string): Promise<void> {
    const buffer = this.buffers.get(key);
    if (!buffer) return;
    buffer.burstTimer = null;

    const nowMs = this.clock.now().getTime();
    const ctx = buffer.latestContext;
    if (
      buffer.items.length === 0 ||
      isUserActivelyViewingRoom(ctx.userId, ctx.roomId, nowMs)
    ) {
      this.cancelForRoom(ctx.userId, ctx.roomId);
      return;
    }

    const itemsSnapshot = [...buffer.items];
    buffer.items = [];

    // 외부 HTTP 전송 중 후속 메시지가 들어와도 중복 즉시 발송되지 않도록 쿨다운을 먼저 시작합니다.
    buffer.lastDeliveredAtMs = nowMs;
    const cooldownTimer = setTimeout(() => {
      void this.onCooldownEnd(key);
    }, ChatPushCoalescer.ROOM_COOLDOWN_MS);
    cooldownTimer.unref?.();
    buffer.cooldownTimer = cooldownTimer;

    const shouldDelayMobile =
      hasActiveDesktopClient(ctx.userId, nowMs) && ctx.mobilePushDelaySeconds > 0;

    if (shouldDelayMobile) {
      const payload = NotificationDeliveryPolicy.formatCoalescedChatPush(itemsSnapshot);
      this.scheduleMobileDelayed(key, itemsSnapshot, ctx, ctx.mobilePushDelaySeconds * 1_000);
      await this.safeDeliver({ context: ctx, payload, target: "desktop" });
      return;
    }

    // PC가 유휴로 전환된 경우 남아 있던 이전 모바일 지연 버퍼도 합쳐 한 번에 전달합니다.
    let combinedItems = itemsSnapshot;
    const existingDelayed = this.delayedMobile.get(key);
    if (existingDelayed) {
      clearTimeout(existingDelayed.timer);
      this.delayedMobile.delete(key);
      combinedItems = [...existingDelayed.items, ...itemsSnapshot].slice(
        -ChatPushCoalescer.MAX_BUFFERED_ITEMS,
      );
    }
    const payload = NotificationDeliveryPolicy.formatCoalescedChatPush(combinedItems);
    await this.safeDeliver({ context: ctx, payload, target: "all" });
  }

  private async onCooldownEnd(key: string): Promise<void> {
    const buffer = this.buffers.get(key);
    if (!buffer) return;
    buffer.cooldownTimer = null;

    const nowMs = this.clock.now().getTime();
    const ctx = buffer.latestContext;
    if (isUserActivelyViewingRoom(ctx.userId, ctx.roomId, nowMs)) {
      this.cancelForRoom(ctx.userId, ctx.roomId);
      return;
    }
    if (buffer.items.length === 0) {
      this.buffers.delete(key);
      return;
    }

    await this.flushBurst(key);
  }

  private scheduleMobileDelayed(
    key: string,
    items: ReadonlyArray<CoalescedItem>,
    context: CoalescedChatPushEntry,
    delayMs: number,
  ): void {
    const existing = this.delayedMobile.get(key);
    if (existing) {
      existing.items.push(...items);
      if (existing.items.length > ChatPushCoalescer.MAX_BUFFERED_ITEMS) {
        existing.items.splice(0, existing.items.length - ChatPushCoalescer.MAX_BUFFERED_ITEMS);
      }
      existing.latestContext = context;
      return;
    }

    const timer = setTimeout(() => {
      void this.flushDelayedMobile(key);
    }, delayMs);
    timer.unref?.();
    this.delayedMobile.set(key, {
      items: [...items],
      latestContext: context,
      timer,
    });
  }

  private async flushDelayedMobile(key: string): Promise<void> {
    const delayed = this.delayedMobile.get(key);
    if (!delayed) return;
    this.delayedMobile.delete(key);

    const nowMs = this.clock.now().getTime();
    const ctx = delayed.latestContext;
    if (
      delayed.items.length === 0 ||
      isUserActivelyViewingRoom(ctx.userId, ctx.roomId, nowMs)
    ) {
      return;
    }

    const payload = NotificationDeliveryPolicy.formatCoalescedChatPush(delayed.items);
    await this.safeDeliver({ context: ctx, payload, target: "mobile" });
  }

  private async safeDeliver(request: CoalescedChatPushDeliverRequest): Promise<void> {
    if (!this.deliverHandler) return;
    try {
      await this.deliverHandler(request);
    } catch (err: unknown) {
      this.logger.warn(
        `병합 채팅 푸시 발송 실패 (${request.target}): ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private static buildKey(userId: string, roomId: string): string {
    return `${userId}:${roomId}`;
  }
}

export type PushDeliveryTarget = "all" | "desktop" | "mobile";

export interface CoalescedItem {
  readonly title: string;
  readonly body: string;
}

export interface CoalescedChatPushEntry {
  readonly userId: string;
  readonly roomId: string;
  readonly roomPublicId: string | null;
  readonly title: string;
  readonly body: string;
  readonly deepLinkPath: string;
  readonly tag: string;
  readonly unreadCount?: number;
  readonly mobilePushDelaySeconds: 0 | 15 | 30 | 60;
}

export interface CoalescedChatPushDeliverRequest {
  readonly context: CoalescedChatPushEntry;
  readonly payload: { readonly title: string; readonly body: string };
  readonly target: PushDeliveryTarget;
}

export type CoalescedChatPushDeliverHandler = (
  request: CoalescedChatPushDeliverRequest,
) => Promise<void>;

interface RoomPushBuffer {
  items: CoalescedItem[];
  firstEnqueuedAtMs: number;
  lastDeliveredAtMs: number | null;
  burstTimer: ReturnType<typeof setTimeout> | null;
  cooldownTimer: ReturnType<typeof setTimeout> | null;
  latestContext: CoalescedChatPushEntry;
}

interface DelayedMobilePush {
  items: CoalescedItem[];
  latestContext: CoalescedChatPushEntry;
  timer: ReturnType<typeof setTimeout>;
}
