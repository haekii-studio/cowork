import crypto from "node:crypto";
import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { RawData, WebSocket } from "ws";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { subscribeNotificationCreated } from "../../../../shared/security/notification-event.bus";
import {
  clearConnectionActivity,
  disposePresenceTracker,
  emitUserRoomAcknowledged,
  markUserConnectionAdded,
  markUserConnectionRemoved,
  resolveEffectivePresence,
  subscribePresenceConnectivity,
  subscribePresencePreferenceChanged,
  updateConnectionActivity,
  type ClientDeviceKind,
} from "../../../../shared/security/presence-tracker";
import { subscribeSessionRevoked } from "../../../../shared/security/session-revocation.bus";
import {
  HmacSessionSigner,
  IDENTITY_FACADE_TOKEN,
  type AuthPrincipal,
  type IdentityFacade,
} from "../../../identity";
import {
  REALTIME_BROKER_PORT,
  type RealtimeBrokerPort,
} from "../../domain/ports/realtime-broker.port";
import {
  CHAT_ROOM_REPOSITORY,
  type ChatRoomRepository,
} from "../../domain/room/chat-room.repository";

/**
 * 탭당 단일 WebSocket 연결(/ws/messages)을 인증·관리합니다.
 * 실시간 메시지 수신, 봇 스트리밍, 입력 중 표시, 읽음 동기화를 담당합니다.
 */
@Injectable()
export class MessagingWsGateway implements OnModuleInit, OnModuleDestroy {
  private static readonly UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  private static readonly TYPING_THROTTLE_MS = 1_000;
  private static readonly TYPING_STOP_THROTTLE_MS = 250;
  private static readonly WATCHDOG_INTERVAL_MS = 30_000;
  private static readonly SOCKET_IDLE_TIMEOUT_MS = 75_000;
  private static readonly DESKTOP_ORIGINS = [
    "fellow://app",
    "fellow-dev://app",
    "cowork://app",
    "cowork-dev://app",
    "coop://app",
    "coop-dev://app",
  ] as const;

  private readonly logger = new Logger(MessagingWsGateway.name);
  private readonly activeConnections = new Map<
    string,
    { socket: WebSocket; lastActivityMs: number; cleanup: () => void }
  >();
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;
  private unsubscribeSessionRevoked: (() => void) | null = null;
  private unsubscribeNotificationCreated: (() => void) | null = null;
  private unsubscribePresenceConnectivity: (() => void) | null = null;
  private unsubscribePresencePreference: (() => void) | null = null;

  constructor(
    @Inject(IDENTITY_FACADE_TOKEN) private readonly identity: IdentityFacade,
    @Inject(CHAT_ROOM_REPOSITORY) private readonly roomRepo: ChatRoomRepository,
    @Inject(REALTIME_BROKER_PORT) private readonly broker: RealtimeBrokerPort,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    this.unsubscribeSessionRevoked = subscribeSessionRevoked((event) => {
      this.broker.disconnectSession(event.userId, event.sessionId);
    });
    this.unsubscribeNotificationCreated = subscribeNotificationCreated((event) => {
      this.broker.publishToUser(event.userId, {
        type: "notification.created",
        notification: event.notification,
      });
    });
    this.unsubscribePresenceConnectivity = subscribePresenceConnectivity(
      ({ userId, connected }) => {
        if (!connected) {
          this.broker.publishToAll({
            type: "presence.changed",
            userId,
            presenceStatus: "offline",
          });
          return;
        }
        void this.identity
          .findUsersByIds([userId])
          .then((users) => {
            const status = users.get(userId)?.presenceStatus ?? "online";
            this.broker.publishToAll({
              type: "presence.changed",
              userId,
              presenceStatus: status,
            });
          })
          .catch(() => undefined);
      },
    );
    this.unsubscribePresencePreference = subscribePresencePreferenceChanged(
      ({ userId, preferredStatus }) => {
        const effective = resolveEffectivePresence(userId, preferredStatus);
        this.broker.publishToAll({
          type: "presence.changed",
          userId,
          presenceStatus: effective,
        });
      },
    );
    this.watchdogTimer = setInterval(() => {
      const nowMs = Date.now();
      for (const entry of Array.from(this.activeConnections.values())) {
        if (nowMs - entry.lastActivityMs > MessagingWsGateway.SOCKET_IDLE_TIMEOUT_MS) {
          try {
            entry.socket.terminate();
          } catch {
            // 이미 닫힌 소켓의 종료 예외는 무시합니다.
          }
          entry.cleanup();
        }
      }
    }, MessagingWsGateway.WATCHDOG_INTERVAL_MS);
    this.watchdogTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    this.unsubscribeSessionRevoked?.();
    this.unsubscribeSessionRevoked = null;
    this.unsubscribeNotificationCreated?.();
    this.unsubscribeNotificationCreated = null;
    this.unsubscribePresenceConnectivity?.();
    this.unsubscribePresenceConnectivity = null;
    this.unsubscribePresencePreference?.();
    this.unsubscribePresencePreference = null;
    this.activeConnections.clear();
    disposePresenceTracker();
  }

  registerRoute(fastify: FastifyInstance): void {
    fastify.get("/ws/messages", { websocket: true }, async (socket: WebSocket, req) => {
      try {
        if (!MessagingWsGateway.isAllowedOrigin(req)) {
          socket.close(4003, "Forbidden origin");
          return;
        }
        const principal = await this.authenticateUpgrade(req);
        if (!principal) {
          socket.close(4001, "Unauthorized");
          return;
        }

        const connectionId = crypto.randomUUID();
        const typingState = { lastStartMs: 0, lastStopMs: 0 };
        let cleanedUp = false;
        const cleanup = () => {
          if (cleanedUp) return;
          cleanedUp = true;
          this.activeConnections.delete(connectionId);
          clearConnectionActivity(connectionId);
          this.broker.unregisterConnection(principal.userId, connectionId);
          markUserConnectionRemoved(principal.userId);
        };
        const connectionEntry = { socket, lastActivityMs: Date.now(), cleanup };
        this.activeConnections.set(connectionId, connectionEntry);

        this.broker.registerConnection({
          connectionId,
          userId: principal.userId,
          sessionId: principal.sessionId ?? null,
          sendJson: (payload) => {
            if (socket.readyState === 1) {
              socket.send(JSON.stringify(payload));
            }
          },
          close: (code, reason) => socket.close(code, reason),
        });
        markUserConnectionAdded(principal.userId);

        socket.send(
          JSON.stringify({
            type: "connected",
            userId: principal.userId,
            serverTime: this.clock.now().toISOString(),
          }),
        );

        socket.on("pong", () => {
          connectionEntry.lastActivityMs = Date.now();
        });

        socket.on("message", (raw: RawData) => {
          connectionEntry.lastActivityMs = Date.now();
          void this.handleClientFrame(connectionId, principal, socket, raw, typingState).catch(
            (err: unknown) => {
              this.logger.warn(
                `WebSocket 프레임 처리 오류 (${connectionId}): ${err instanceof Error ? err.message : String(err)}`,
              );
            },
          );
        });

        socket.on("close", cleanup);
        socket.on("error", (err: Error) => {
          this.logger.debug(`WebSocket 오류 (${connectionId}): ${err.message}`);
          cleanup();
        });
      } catch (err) {
        this.logger.warn(
          `WebSocket 업그레이드 오류: ${err instanceof Error ? err.message : String(err)}`,
        );
        socket.close(1011, "Internal server error");
      }
    });
  }

  private async authenticateUpgrade(req: FastifyRequest): Promise<AuthPrincipal | null> {
    const query = req.query as Record<string, unknown> | undefined;
    const rawTicket = typeof query?.ticket === "string" ? query.ticket.trim() : "";
    if (rawTicket) {
      // 티켓 파라미터가 명시된 경우 위조/만료 티켓이 쿠키·헤더로 우회되지 않도록 즉시 결과를 반환합니다.
      return this.identity.consumeWsTicket(rawTicket, req.ip ?? null);
    }

    const authHeader = req.headers.authorization;
    if (typeof authHeader === "string" && authHeader.toLowerCase().startsWith("bearer ")) {
      const rawToken = authHeader.slice(7).trim();
      if (rawToken) {
        const principal = await this.identity.authenticateBearerToken(rawToken, req.ip ?? null);
        if (principal) return principal;
      }
    }

    const parsedCookies: Record<string, string | undefined> = {
      ...MessagingWsGateway.parseCookieHeader(req.headers.cookie),
      ...((req.cookies as Record<string, string | undefined> | undefined) ?? {}),
    };
    const sessionToken = HmacSessionSigner.readSessionCookie(parsedCookies);
    if (!sessionToken) return null;
    return this.identity.authenticateSessionToken(sessionToken, req.ip ?? null);
  }

  private async handleClientFrame(
    connectionId: string,
    principal: AuthPrincipal,
    socket: WebSocket,
    raw: RawData,
    typingState: { lastStartMs: number; lastStopMs: number },
  ): Promise<void> {
    let parsed: Record<string, unknown>;
    try {
      const text = typeof raw === "string" ? raw : Buffer.from(raw as Buffer).toString("utf8");
      const json: unknown = JSON.parse(text);
      if (typeof json !== "object" || json === null) return;
      parsed = json as Record<string, unknown>;
    } catch {
      return;
    }

    const type = parsed.type;
    if (type === "ping") {
      if (socket.readyState === 1) {
        socket.send(
          JSON.stringify({ type: "pong", serverTime: this.clock.now().toISOString() }),
        );
      }
      return;
    }

    if (type === "presence.activity") {
      const rawRoomId = parsed.activeRoomId;
      let activeRoomId: string | null = null;
      if (typeof rawRoomId === "string" && rawRoomId.trim()) {
        const trimmed = rawRoomId.trim();
        if (!MessagingWsGateway.UUID_REGEX.test(trimmed)) return;
        activeRoomId = trimmed;
      }
      const deviceKind: ClientDeviceKind =
        parsed.deviceKind === "mobile" ? "mobile" : "desktop";
      updateConnectionActivity({
        connectionId,
        userId: principal.userId,
        deviceKind,
        viewingRoomId: activeRoomId,
        active: Boolean(parsed.active),
        nowMs: this.clock.now().getTime(),
      });
      return;
    }

    if (type === "typing" && typeof parsed.roomId === "string") {
      const roomId = parsed.roomId.trim();
      if (!MessagingWsGateway.UUID_REGEX.test(roomId)) return;
      const isTyping = Boolean(parsed.isTyping);
      const nowMs = this.clock.now().getTime();
      if (isTyping) {
        if (nowMs - typingState.lastStartMs < MessagingWsGateway.TYPING_THROTTLE_MS) return;
        typingState.lastStartMs = nowMs;
      } else {
        if (nowMs - typingState.lastStopMs < MessagingWsGateway.TYPING_STOP_THROTTLE_MS) return;
        typingState.lastStopMs = nowMs;
      }
      const { member, userIds } = await this.tx.inReadTx(async () => ({
        member: await this.roomRepo.findActiveUserMember(roomId, principal.userId),
        userIds: await this.roomRepo.listActiveUserIdsInRoom(roomId),
      }));
      if (!member) return;
      const others = userIds.filter((uid) => uid !== principal.userId);
      this.broker.publishToUsers(others, {
        type: "typing",
        roomId,
        userId: principal.userId,
        displayName: principal.displayName,
        isTyping,
      });
      return;
    }

    if (
      type === "room.read" &&
      typeof parsed.roomId === "string" &&
      typeof parsed.seq === "number" &&
      Number.isFinite(parsed.seq)
    ) {
      const roomId = parsed.roomId.trim();
      if (!MessagingWsGateway.UUID_REGEX.test(roomId)) return;
      const seq = Math.max(0, Math.floor(parsed.seq));
      const updated = await this.tx.inWriteTx(async () => {
        const room = await this.roomRepo.findById(roomId);
        const member = room
          ? await this.roomRepo.findActiveUserMember(roomId, principal.userId)
          : null;
        if (!room || !member) return null;
        member.markRead(Math.min(seq, room.lastSeq));
        await this.roomRepo.saveMember(member);
        const userIds = await this.roomRepo.listActiveUserIdsInRoom(roomId);
        return { lastReadSeq: member.lastReadSeq, userIds };
      });
      if (updated) {
        emitUserRoomAcknowledged(principal.userId, roomId);
        this.broker.publishToUsers(updated.userIds, {
          type: "read.updated",
          roomId,
          userId: principal.userId,
          lastReadSeq: updated.lastReadSeq,
        });
      }
    }
  }

  private static isAllowedOrigin(req: FastifyRequest): boolean {
    const rawOrigin = req.headers.origin;
    if (typeof rawOrigin !== "string" || !rawOrigin.trim()) {
      return true;
    }
    const origin = rawOrigin.trim().replace(/\/+$/, "");
    const env = getEnv();
    const allowed = new Set<string>([
      ...env.WEB_ORIGIN.split(",")
        .map((s) => s.trim().replace(/\/+$/, ""))
        .filter(Boolean),
      ...MessagingWsGateway.DESKTOP_ORIGINS,
    ]);
    try {
      allowed.add(new URL(env.FELLOW_PUBLIC_URL).origin);
    } catch {
      // 잘못된 환경 변수 URL은 허용 목록 추가만 생략합니다.
    }
    if (allowed.has(origin)) {
      return true;
    }
    try {
      const parsedOrigin = new URL(origin);
      const reqHost = req.headers.host?.trim().toLowerCase();
      if (
        (parsedOrigin.protocol === "http:" || parsedOrigin.protocol === "https:") &&
        reqHost &&
        parsedOrigin.host.toLowerCase() === reqHost
      ) {
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  private static parseCookieHeader(
    cookieHeader: string | undefined,
  ): Record<string, string | undefined> {
    const out: Record<string, string | undefined> = {};
    if (!cookieHeader) return out;
    for (const part of cookieHeader.split(";")) {
      const idx = part.indexOf("=");
      if (idx <= 0) continue;
      const key = part.slice(0, idx).trim();
      const rawValue = part.slice(idx + 1).trim();
      if (!key) continue;
      try {
        out[key] = decodeURIComponent(rawValue);
      } catch {
        // 잘못 인코딩된 쿠키 값으로 WS 업그레이드 예외가 발생하지 않도록 건너뜁니다.
        out[key] = undefined;
      }
    }
    return out;
  }
}
