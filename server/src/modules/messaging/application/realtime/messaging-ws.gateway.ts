import crypto from "node:crypto";
import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { RawData, WebSocket } from "ws";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { subscribeNotificationCreated } from "../../../../shared/security/notification-event.bus";
import { subscribeSessionRevoked } from "../../../../shared/security/session-revocation.bus";
import {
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

  private readonly logger = new Logger(MessagingWsGateway.name);
  private unsubscribeSessionRevoked: (() => void) | null = null;
  private unsubscribeNotificationCreated: (() => void) | null = null;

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
  }

  onModuleDestroy(): void {
    this.unsubscribeSessionRevoked?.();
    this.unsubscribeSessionRevoked = null;
    this.unsubscribeNotificationCreated?.();
    this.unsubscribeNotificationCreated = null;
  }

  registerRoute(fastify: FastifyInstance): void {
    fastify.get("/ws/messages", { websocket: true }, async (socket: WebSocket, req) => {
      const principal = await this.authenticateUpgrade(req);
      if (!principal) {
        socket.close(4001, "Unauthorized");
        return;
      }

      const connectionId = crypto.randomUUID();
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

      socket.send(
        JSON.stringify({
          type: "connected",
          userId: principal.userId,
          serverTime: this.clock.now().toISOString(),
        }),
      );

      socket.on("message", (raw: RawData) => {
        void this.handleClientFrame(principal, socket, raw).catch((err: unknown) => {
          this.logger.warn(
            `WebSocket 프레임 처리 오류 (${connectionId}): ${err instanceof Error ? err.message : String(err)}`,
          );
        });
      });

      const cleanup = () => {
        this.broker.unregisterConnection(principal.userId, connectionId);
      };
      socket.on("close", cleanup);
      socket.on("error", (err: Error) => {
        this.logger.debug(`WebSocket 오류 (${connectionId}): ${err.message}`);
        cleanup();
      });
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

    const cookieMap = req.cookies as Record<string, string | undefined> | undefined;
    const sessionToken =
      cookieMap?.cowork_session ??
      MessagingWsGateway.extractCookieValue(req.headers.cookie, "cowork_session") ??
      cookieMap?.den_session ??
      MessagingWsGateway.extractCookieValue(req.headers.cookie, "den_session");
    if (!sessionToken) return null;
    return this.identity.authenticateSessionToken(sessionToken, req.ip ?? null);
  }

  private async handleClientFrame(
    principal: AuthPrincipal,
    socket: WebSocket,
    raw: RawData,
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

    if (type === "typing" && typeof parsed.roomId === "string") {
      const roomId = parsed.roomId.trim();
      if (!MessagingWsGateway.UUID_REGEX.test(roomId)) return;
      const isTyping = Boolean(parsed.isTyping);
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
        this.broker.publishToUsers(updated.userIds, {
          type: "read.updated",
          roomId,
          userId: principal.userId,
          lastReadSeq: updated.lastReadSeq,
        });
      }
    }
  }

  private static extractCookieValue(cookieHeader: string | undefined, name: string): string | null {
    if (!cookieHeader) return null;
    for (const part of cookieHeader.split(";")) {
      const [k, ...rest] = part.split("=");
      if (k && k.trim() === name) {
        return decodeURIComponent(rest.join("=").trim());
      }
    }
    return null;
  }
}
