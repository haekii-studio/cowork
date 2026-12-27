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
  private readonly ticketKeysByUser = new Map<string, Set<string>>();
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
    this.ticketKeysByUser.clear();
  }

  issue(record: Omit<WsTicketRecord, "expiresAtMs">): IssuedWsTicket {
    const nowMs = this.clock.now().getTime();
    this.pruneExpired(nowMs);

    // 비정상 폭주 시 가장 오래된 미사용 티켓부터 비워 메모리 증가를 상한 이내로 제한합니다.
    if (this.tickets.size >= InMemoryWsTicketStore.MAX_TICKETS) {
      const oldest = this.tickets.entries().next().value;
      if (oldest) {
        this.deleteEntry(oldest[0], oldest[1].userId);
      }
    }

    const ticket = `${InMemoryWsTicketStore.TICKET_PREFIX}${crypto.randomBytes(32).toString("base64url")}`;
    const expiresAtMs = nowMs + InMemoryWsTicketStore.TTL_SECONDS * 1000;
    this.tickets.set(ticket, { ...record, expiresAtMs });
    this.trackKey(record.userId, ticket);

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
    this.deleteEntry(trimmed, record.userId);

    if (record.expiresAtMs <= this.clock.now().getTime()) {
      return null;
    }
    return record;
  }

  revokeBySession(userId: string, sessionId: string | null): void {
    const keys = this.ticketKeysByUser.get(userId);
    if (!keys || keys.size === 0) return;

    for (const key of Array.from(keys)) {
      const record = this.tickets.get(key);
      if (!record) {
        keys.delete(key);
        continue;
      }
      if (sessionId === null || record.sessionId === sessionId) {
        this.deleteEntry(key, userId);
      }
    }
  }

  private pruneExpired(nowMs: number): void {
    // TTL이 고정이고 Map이 삽입 순서를 유지하므로 만료되지 않은 첫 항목에서 조기 종료합니다.
    for (const [key, record] of this.tickets.entries()) {
      if (record.expiresAtMs <= nowMs) {
        this.deleteEntry(key, record.userId);
      } else {
        break;
      }
    }
  }

  private trackKey(userId: string, key: string): void {
    let keys = this.ticketKeysByUser.get(userId);
    if (!keys) {
      keys = new Set<string>();
      this.ticketKeysByUser.set(userId, keys);
    }
    keys.add(key);
  }

  private deleteEntry(key: string, userId: string): void {
    this.tickets.delete(key);
    const keys = this.ticketKeysByUser.get(userId);
    if (!keys) return;
    keys.delete(key);
    if (keys.size === 0) {
      this.ticketKeysByUser.delete(userId);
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
