import { describe, expect, it, vi } from "vitest";
import { BusinessException } from "../src/shared/error/business-exception";
import type { Clock } from "../src/shared/domain/clock";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import type { AuthPrincipal } from "../src/modules/identity";
import { MessagesService } from "../src/modules/messaging/application/messages/messages.service";
import { MessagingErrorCode } from "../src/modules/messaging/application/messaging.error-code";
import type { BotTurnOrchestrator } from "../src/modules/messaging/application/runtime/bot-turn.orchestrator";
import type { MessagingPresenter } from "../src/modules/messaging/application/runtime/messaging-presenter";
import type { ChatMessage } from "../src/modules/messaging/domain/message/chat-message";
import type { ChatMessageRepository } from "../src/modules/messaging/domain/message/chat-message.repository";
import { ChatRoom } from "../src/modules/messaging/domain/room/chat-room";
import { ChatRoomMember } from "../src/modules/messaging/domain/room/chat-room-member";
import type { ChatRoomRepository } from "../src/modules/messaging/domain/room/chat-room.repository";
import { InMemoryRealtimeBroker } from "../src/modules/messaging/infrastructure/in-memory-realtime.broker";

describe("MessagesService.syncLocalRun 로컬 프로바이더 완료 턴 동기화", () => {
  const fixedNow = new Date("2026-12-26T09:00:00.000Z");
  const clock: Clock = { now: () => fixedNow };
  const tx: TxManager = {
    current: () => {
      throw new Error("not used");
    },
    inReadTx: async <T>(fn: () => Promise<T>) => fn(),
    inWriteTx: async <T>(fn: () => Promise<T>) => fn(),
  };

  const principal: AuthPrincipal = {
    userId: "00000000-0000-4000-8000-000000000001",
    email: "member@example.com",
    displayName: "테스트 멤버",
    role: "member",
    permissions: [],
    authType: "session",
    scopes: [],
    allowedProjectIds: null,
  };

  function createHarness(roomKind: "bot_dm" | "group", isMember = true) {
    const room = ChatRoom.reconstitute({
      id: "00000000-0000-4000-8000-000000000100",
      publicId: "RmLocl123456",
      kind: roomKind,
      roomType: "group",
      name: roomKind === "bot_dm" ? "개인 비서" : "개발 채널",
      description: "",
      directKey: null,
      primaryBotId: roomKind === "bot_dm" ? "00000000-0000-4000-8000-000000000200" : null,
      defaultBotIds: [],
      overrideModel: null,
      overrideThinking: null,
      approvalPolicy: "read_auto",
      retentionDays: 0,
      createdByUserId: principal.userId,
      lastSeq: 0,
      contextResetSeq: 0,
      rollingSummary: "",
      summarizedUntilSeq: 0,
      lastMessagePreview: "",
      lastMessageAt: fixedNow,
      archivedAt: null,
      createdAt: fixedNow,
      updatedAt: fixedNow,
    });

    const membership = ChatRoomMember.reconstitute({
      id: "00000000-0000-4000-8000-000000000300",
      roomId: room.id,
      memberType: "user",
      userId: principal.userId,
      botId: null,
      role: "owner",
      lastReadSeq: 0,
      pinned: false,
      muted: false,
      notifyMode: "all",
      hidden: false,
      joinedAt: fixedNow,
      leftAt: null,
    });

    let seq = 0;
    const savedMessages = new Map<string, ChatMessage>();
    const byClientId = new Map<string, ChatMessage>();

    const roomRepo = {
      findById: async () => room,
      findActiveUserMember: async () => (isMember ? membership : null),
      listActiveMembers: async () => [membership],
      allocateNextSeq: async () => {
        seq += 1;
        return seq;
      },
      saveRoom: async () => undefined,
      saveMember: async () => undefined,
    } as unknown as ChatRoomRepository;

    const messageRepo = {
      findMessageById: async (id: string) => savedMessages.get(id) ?? null,
      findMessageByClientId: async (_roomId: string, clientMsgId: string) =>
        byClientId.get(clientMsgId) ?? null,
      saveMessage: async (msg: ChatMessage) => {
        savedMessages.set(msg.id, msg);
        if (msg.clientMsgId) byClientId.set(msg.clientMsgId, msg);
      },
    } as unknown as ChatMessageRepository;

    const presenter = {
      resolveActors: async () => ({ users: new Map(), bots: new Map() }),
      toMessageViews: (params: { messages: ChatMessage[] }) =>
        params.messages.map((m) => ({
          id: m.id,
          roomId: m.roomId,
          seq: m.seq,
          clientMsgId: m.clientMsgId,
          senderType: m.senderType,
          senderUserId: m.senderUserId,
          senderBotId: m.senderBotId,
          senderName: m.senderType === "user" ? "테스트 멤버" : "개인 비서",
          senderAvatarShape: null,
          senderAvatarColor: null,
          senderAvatarUrl: null,
          messageKind: m.messageKind,
          bodyText: m.bodyText,
          bodyDoc: null,
          replyTo: null,
          mentions: [],
          toolCalls: [...m.toolCallsJson],
          modelUsed: m.modelUsed,
          attachments: [],
          reactions: [],
          approvals: [],
          createdAt: m.createdAt.toISOString(),
          editedAt: null,
          deleted: false,
        })),
    } as unknown as MessagingPresenter;

    const triggerReplyInBackground = vi.fn();
    const botOrchestrator = { triggerReplyInBackground } as unknown as BotTurnOrchestrator;
    const broker = new InMemoryRealtimeBroker();
    const publishSpy = vi.spyOn(broker, "publishToUsers");

    const service = new MessagesService(
      roomRepo,
      messageRepo,
      {} as never,
      {} as never,
      {} as never,
      broker,
      {} as never,
      botOrchestrator,
      presenter,
      tx,
      clock,
    );

    return { room, service, savedMessages, triggerReplyInBackground, publishSpy };
  }

  it("bot_dm 방에 사용자 질문과 로컬 응답을 멱등 저장하고 서버 봇은 호출하지 않는다", async () => {
    const h = createHarness("bot_dm");
    const payload = {
      clientRunId: "run-123",
      providerKind: "codex" as const,
      providerLabel: "Codex",
      modelId: "gpt-5.3-codex",
      promptText: "안녕?",
      replyText: "안녕하세요! 로컬 Codex 응답입니다.",
      toolCalls: [{ callId: "c1", toolName: "read_file", status: "completed" as const }],
    };

    const first = await h.service.syncLocalRun(principal, h.room.id, payload);
    expect(first.duplicate).toBe(false);
    expect(first.userMessage.seq).toBe(1);
    expect(first.assistantMessage.seq).toBe(2);
    expect(first.assistantMessage.modelUsed).toBe("local:codex/gpt-5.3-codex");
    expect(first.assistantMessage.toolCalls[0]?.status).toBe("ok");
    expect(h.triggerReplyInBackground).not.toHaveBeenCalled();
    expect(h.publishSpy).toHaveBeenCalledTimes(2);

    const retry = await h.service.syncLocalRun(principal, h.room.id, payload);
    expect(retry.duplicate).toBe(true);
    expect(retry.assistantMessage.id).toBe(first.assistantMessage.id);
    expect(h.savedMessages.size).toBe(2);
    expect(h.publishSpy).toHaveBeenCalledTimes(2);
  });

  it("그룹 방에서는 로컬 프로바이더 동기화를 거부한다", async () => {
    const h = createHarness("group");
    await expect(
      h.service.syncLocalRun(principal, h.room.id, {
        clientRunId: "run-grp",
        providerKind: "claude",
        providerLabel: "Claude Code",
        modelId: "claude-sonnet-4-5",
        promptText: "질문",
        replyText: "응답",
        toolCalls: [],
      }),
    ).rejects.toMatchObject({
      errorCode: MessagingErrorCode.MESSAGE_FORBIDDEN,
    });
    expect(h.savedMessages.size).toBe(0);
  });

  it("비멤버 방 접근은 ROOM_NOT_FOUND로 차단한다", async () => {
    const h = createHarness("bot_dm", false);
    let caught: unknown;
    try {
      await h.service.syncLocalRun(principal, h.room.id, {
        clientRunId: "run-no-mem",
        providerKind: "antigravity",
        providerLabel: "Antigravity",
        modelId: "gemini-2.5-pro",
        promptText: "질문",
        replyText: "응답",
        toolCalls: [],
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(BusinessException);
    expect((caught as BusinessException).errorCode).toBe(MessagingErrorCode.ROOM_NOT_FOUND);
  });
});
