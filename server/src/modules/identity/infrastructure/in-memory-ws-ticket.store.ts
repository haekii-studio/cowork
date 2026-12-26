import crypto from "node:crypto";
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../shared/domain/clock";
import { subscribeSessionRevoked } from "../../../shared/security/session-revocation.bus";

/**
 * 단일 인스턴스 셀프호스팅용 단기 일회용 WebSocket 티켓 저장소입니다.
 * URL 쿼리에 장기 Bearer 토큰을 노출하지 않도록 30초 TTL·1회 소비·세션 폐기 연동을 강제합니다.
 */
@Injectable()
export class InMemoryWsTicketStore implements OnModuleInit, OnModuleDestroy {
  static readonly TICKET_PREFIX = "cowork_wst_";
  static readonly TTL_SECONDS = 30;
  private static readonly MAX_TICKETS = 10_000;

  private readonly tickets = new Map<string, WsTicketRecord>();
  private unsubscribeSessionRevoked: (() => void) | null = null;

  constructor(@Inject(CLOCK_TOKEN) private readonly clock: Clock) {}

  onModuleInit(): void {
    this.unsubscribeSessionRevoked = subscribeSessionRevoked((event) => {
      this.revokeBySession(event.userId, event.sessionId);
    });
  }

  onModuleDestroy(): void {
    this.unsubscribeSessionRevoked?.();
    this.unsubscribeSessionRevoked = null;
    this.tickets.clear();
  }

  issue(record: Omit<WsTicketRecord, "expiresAtMs">): IssuedWsTicket {
    const nowMs = this.clock.now().getTime();
    this.pruneExpired(nowMs);

    // 비정상 폭주 시 가장 오래된 미사용 티켓부터 비워 메모리 증가를 상한 이내로 제한합니다.
    if (this.tickets.size >= InMemoryWsTicketStore.MAX_TICKETS) {
      const oldestKey = this.tickets.keys().next().value;
      if (oldestKey) this.tickets.delete(oldestKey);
    }

    const ticket = `${InMemoryWsTicketStore.TICKET_PREFIX}${crypto.randomBytes(32).toString("base64url")}`;
    const expiresAtMs = nowMs + InMemoryWsTicketStore.TTL_SECONDS * 1000;
    this.tickets.set(ticket, { ...record, expiresAtMs });

    return {
      ticket,
      expiresAt: new Date(expiresAtMs),
      expiresInSeconds: InMemoryWsTicketStore.TTL_SECONDS,
    };
  }

  consume(ticket: string): WsTicketRecord | null {
    const trimmed = ticket.trim();
    if (!trimmed.startsWith(InMemoryWsTicketStore.TICKET_PREFIX)) {
      return null;
    }

    const record = this.tickets.get(trimmed);
    if (!record) return null;
    this.tickets.delete(trimmed);

    if (record.expiresAtMs <= this.clock.now().getTime()) {
      return null;
    }
    return record;
  }

  revokeBySession(userId: string, sessionId: string | null): void {
    for (const [key, record] of this.tickets.entries()) {
      if (record.userId !== userId) continue;
      if (sessionId === null || record.sessionId === sessionId) {
        this.tickets.delete(key);
      }
    }
  }

  private pruneExpired(nowMs: number): void {
    for (const [key, record] of this.tickets.entries()) {
      if (record.expiresAtMs <= nowMs) {
        this.tickets.delete(key);
      }
    }
  }
}

export interface WsTicketRecord {
  readonly userId: string;
  readonly authType: "session" | "pat";
  readonly sessionId: string | null;
  readonly patId: string | null;
  readonly expiresAtMs: number;
}

export interface IssuedWsTicket {
  readonly ticket: string;
  readonly expiresAt: Date;
  readonly expiresInSeconds: number;
}
