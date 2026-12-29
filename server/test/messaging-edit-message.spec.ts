import { describe, expect, it, vi } from "vitest";
import type { Clock } from "../src/shared/domain/clock";
import { DomainRuleViolation } from "../src/shared/domain/domain-rule-violation";
import { BusinessException } from "../src/shared/error/business-exception";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import type { AuthPrincipal } from "../src/modules/identity";
import { MessagesService } from "../src/modules/messaging/application/messages/messages.service";
import { MessagingErrorCode } from "../src/modules/messaging/application/messaging.error-code";
import { MessagingPresenter } from "../src/modules/messaging/application/runtime/messaging-presenter";
import { ChatAttachment } from "../src/modules/messaging/domain/message/chat-attachment";
import { ChatMessage } from "../src/modules/messaging/domain/message/chat-message";
import type {
  ChatMessageRepository,
  StoredReactionRow,
} from "../src/modules/messaging/domain/message/chat-message.repository";
import { WorkspaceMessagingPolicy } from "../src/modules/messaging/domain/policy/workspace-messaging-policy";
import type { WorkspaceMessagingPolicyRepository } from "../src/modules/messaging/domain/policy/workspace-messaging-policy.repository";
import { ChatRoom } from "../src/modules/messaging/domain/room/chat-room";
import { ChatRoomMember } from "../src/modules/messaging/domain/room/chat-room-member";
import type { ChatRoomRepository } from "../src/modules/messaging/domain/room/chat-room.repository";
import { DrizzleChatMessageRepository } from "../src/modules/messaging/infrastructure/drizzle-chat-message.repository";
import { InMemoryRealtimeBroker } from "../src/modules/messaging/infrastructure/in-memory-realtime.broker";

describe("메시지 수정 도메인 · 정책 · MessagesService.editMessage", () => {
  const createdAt = new Date("2026-12-27T00:00:00.000Z");
  const oneHourLater = new Date("2026-12-27T01:00:00.000Z");
  const userAId = "00000000-0000-4000-8000-000000000001";
  const userBId = "00000000-0000-4000-8000-000000000002";
  const roomId = "00000000-0000-4000-8000-000000000100";
  const otherRoomId = "00000000-0000-4000-8000-000000000199";

  const principalA: AuthPrincipal = {
    userId: userAId,
    email: "a@example.com",
    displayName: "작성자 A",
    role: "member",
    permissions: [],
    authType: "session",
    scopes: [],
    allowedProjectIds: null,
  };

  function createHarness(options?: {
    now?: Date;
    editWindowHours?: number;
    roomLastSeq?: number;
    message?: ChatMessage;
    attachments?: ChatAttachment[];
    reactions?: StoredReactionRow[];
    isMember?: boolean;
  }) {
    const now = options?.now ?? oneHourLater;
    const clock: Clock = { now: () => now };
    const tx: TxManager = {
      current: () => {
        throw new Error("not used");
      },
      inReadTx: async <T>(fn: () => Promise<T>) => fn(),
      inWriteTx: async <T>(fn: () => Promise<T>) => fn(),
    };

    const room = ChatRoom.reconstitute({
      id: roomId,
      publicId: "RmEdit123456",
      kind: "group",
      roomType: "channel_public",
      name: "일반",
      description: "",
      directKey: null,
      primaryBotId: null,
      defaultBotIds: [],
      overrideModel: null,
      overrideThinking: null,
      approvalPolicy: "read_auto",
      retentionDays: 0,
      createdByUserId: userAId,
      lastSeq: options?.roomLastSeq ?? 1,
      contextResetSeq: 0,
      rollingSummary: "",
      summarizedUntilSeq: 0,
      lastMessagePreview: "초기 메시지",
      lastMessageAt: createdAt,
      archivedAt: null,
      createdAt,
      updatedAt: createdAt,
    });

    const memberA = ChatRoomMember.reconstitute({
      id: "00000000-0000-4000-8000-000000000301",
      roomId,
      memberType: "user",
      userId: userAId,
      botId: null,
      role: "owner",
      lastReadSeq: 1,
      pinned: false,
      muted: false,
      notifyMode: "all",
      hidden: false,
      joinedAt: createdAt,
      leftAt: null,
    });

    const defaultMsg =
      options?.message ??
      ChatMessage.create({
        id: "00000000-0000-4000-8000-000000000401",
        roomId,
        seq: 1,
        senderType: "user",
        senderUserId: userAId,
        bodyText: "초기 메시지",
        bodyDoc: { type: "doc", content: [{ type: "paragraph" }] },
        mentions: [{ kind: "user", id: userBId, label: "팀원 B" }],
        now: createdAt,
      });

    const saveRoomSpy = vi.fn(async () => undefined);
    const saveMessageSpy = vi.fn(async () => undefined);

    const roomRepo = {
      findById: async (id: string) => (id === roomId ? room : null),
      findActiveUserMember: async (_r: string, uid: string) =>
        (options?.isMember ?? true) && uid === userAId ? memberA : null,
      listActiveUserIdsInRoom: async () => [userAId, userBId],
      saveRoom: saveRoomSpy,
    } as unknown as ChatRoomRepository;

    const messageRepo = {
      findMessageById: async (id: string) => (id === defaultMsg.id ? defaultMsg : null),
      listAttachmentsByMessageId: async () => options?.attachments ?? [],
      listReactionsForMessage: async () => options?.reactions ?? [],
      saveMessage: saveMessageSpy,
    } as unknown as ChatMessageRepository;

    const policy =
      options?.editWindowHours !== undefined
        ? WorkspaceMessagingPolicy.reconstitute({
            id: WorkspaceMessagingPolicy.SINGLETON_ID,
            defaultChannelIds: [],
            editWindowHours: options.editWindowHours,
            maxAttachmentMb: 25,
            linkPreviewEnabled: true,
            approvalRoles: ["소유자", "관리자"],
            monthlyBudgetUsd: 250,
            allowModelOverride: true,
            updatedByUserId: userAId,
            updatedAt: createdAt,
          })
        : null;

    const policyRepo = {
      findSingleton: async () => policy,
      save: async () => undefined,
      getCurrentMonthUsageUsd: async () => 0,
    } as unknown as WorkspaceMessagingPolicyRepository;

    const presenter = new MessagingPresenter(
      {
        findUsersByIds: async () =>
          new Map([
            [
              userAId,
              {
                id: userAId,
                email: "a@example.com",
                displayName: "작성자 A",
                role: "member",
                avatarMember: null,
                avatarBgColor: null,
                avatarStyle: "3d",
                avatarUrl: null,
                avatarDominantColor: null,
              },
            ],
          ]),
      } as never,
      {
        findBotsByIds: async () => new Map(),
      } as never,
    );

    const broker = new InMemoryRealtimeBroker();
    const published: Array<{ userId: string; event: Record<string, unknown> }> = [];
    broker.registerConnection({
      connectionId: "conn-a",
      userId: userAId,
      sendJson: (payload) => published.push({ userId: userAId, event: payload as Record<string, unknown> }),
      close: () => undefined,
    });
    broker.registerConnection({
      connectionId: "conn-b",
      userId: userBId,
      sendJson: (payload) => published.push({ userId: userBId, event: payload as Record<string, unknown> }),
      close: () => undefined,
    });

    const service = new MessagesService(
      roomRepo,
      messageRepo,
      {} as never,
      {} as never,
      {} as never,
      broker,
      {} as never,
      {} as never,
      presenter,
      tx,
      clock,
      policyRepo,
    );

    return { room, message: defaultMsg, service, saveRoomSpy, saveMessageSpy, published };
  }

  it("ChatMessage.canBeEditedBy / edit는 소유자·삭제 여부·메시지 종류·본문 길이·빈 본문 규칙을 검증한다", () => {
    const msg = ChatMessage.create({
      id: "m-1",
      roomId,
      seq: 1,
      senderType: "user",
      senderUserId: userAId,
      bodyText: "원본 본문",
      bodyDoc: { type: "doc" },
      mentions: [{ kind: "user", id: userBId, label: "B" }],
      now: createdAt,
    });

    expect(msg.canBeEditedBy(userAId)).toBe(true);
    expect(msg.canBeEditedBy(userBId)).toBe(false);

    expect(() => msg.edit({ bodyText: "   ", now: oneHourLater })).toThrow(DomainRuleViolation);
    expect(() => msg.edit({ bodyText: "a".repeat(16_001), now: oneHourLater })).toThrow(
      DomainRuleViolation,
    );

    // mentions 생략 시 기존 멘션 유지, bodyDoc 생략 시 null 초기화
    msg.edit({ bodyText: "  수정됨  ", now: oneHourLater });
    expect(msg.bodyText).toBe("수정됨");
    expect(msg.bodyDoc).toBeNull();
    expect(msg.mentionsJson).toEqual([{ kind: "user", id: userBId, label: "B" }]);
    expect(msg.editedAt?.toISOString()).toBe(oneHourLater.toISOString());

    // 첨부파일이 있으면 빈 본문 수정 허용
    msg.edit({ bodyText: "   ", allowEmptyBody: true, mentions: [], now: oneHourLater });
    expect(msg.bodyText).toBe("");
    expect(msg.mentionsJson).toEqual([]);

    const systemMsg = ChatMessage.create({
      id: "m-sys",
      roomId,
      seq: 2,
      senderType: "user",
      senderUserId: userAId,
      messageKind: "system",
      bodyText: "시스템 안내",
      now: createdAt,
    });
    expect(systemMsg.canBeEditedBy(userAId)).toBe(false);

    const botMsg = ChatMessage.create({
      id: "m-bot",
      roomId,
      seq: 3,
      senderType: "bot",
      senderBotId: "bot-1",
      bodyText: "봇 응답",
      now: createdAt,
    });
    expect(botMsg.canBeEditedBy(userAId)).toBe(false);

    msg.softDelete(oneHourLater);
    expect(msg.canBeEditedBy(userAId)).toBe(false);
    expect(() => msg.edit({ bodyText: "복구 시도", now: oneHourLater })).toThrow(DomainRuleViolation);
  });

  it("본인 최신 메시지를 수정하면 저장·미리보기 갱신·첨부/반응 보존 및 message.updated(사용자별 reactedByMe) 이벤트를 전파한다", async () => {
    const msgId = "00000000-0000-4000-8000-000000000401";
    const att = ChatAttachment.reconstitute({
      id: "00000000-0000-4000-8000-000000000501",
      roomId,
      messageId: msgId,
      uploadedByUserId: userAId,
      fileName: "spec.pdf",
      mimeType: "application/pdf",
      sizeBytes: 2048,
      storageDriver: "local_cas",
      storageKey: "sha256-spec",
      blobId: null,
      width: null,
      height: null,
      dominantColor: null,
      hasThumbnail: false,
      hasDisplayVariant: false,
      createdAt,
      deletedAt: null,
    });
    const reactions: StoredReactionRow[] = [
      { messageId: msgId, userId: userAId, emoji: "👍" },
    ];
    const h = createHarness({
      roomLastSeq: 1,
      attachments: [att],
      reactions,
      editWindowHours: 24,
    });

    const updated = await h.service.editMessage(principalA, roomId, h.message.id, {
      bodyText: "  수정된 메시지  ",
      bodyDoc: { type: "doc", version: 2 },
      mentions: [{ kind: "entity", id: "ent-1", label: "설계서" }],
    });

    expect(updated.bodyText).toBe("수정된 메시지");
    expect(updated.bodyDoc).toEqual({ type: "doc", version: 2 });
    expect(updated.mentions).toEqual([{ kind: "entity", id: "ent-1", label: "설계서" }]);
    expect(updated.editedAt).toBe(oneHourLater.toISOString());
    expect(updated.attachments).toHaveLength(1);
    expect(updated.reactions[0]).toMatchObject({ emoji: "👍", count: 1, reactedByMe: true });

    expect(h.saveMessageSpy).toHaveBeenCalledTimes(1);
    expect(h.saveRoomSpy).toHaveBeenCalledTimes(1);
    expect(h.room.lastMessagePreview).toBe("수정된 메시지");

    const msgEvents = h.published.filter((p) => p.event.type === "message.updated");
    expect(msgEvents).toHaveLength(2);
    const eventForA = msgEvents.find((p) => p.userId === userAId)?.event as {
      roomId: string;
      message: { reactions: Array<{ reactedByMe: boolean }> };
    };
    const eventForB = msgEvents.find((p) => p.userId === userBId)?.event as {
      roomId: string;
      message: { reactions: Array<{ reactedByMe: boolean }> };
    };
    expect(eventForA.roomId).toBe(roomId);
    expect(eventForA.message.reactions[0]?.reactedByMe).toBe(true);
    expect(eventForB.message.reactions[0]?.reactedByMe).toBe(false);

    const roomEvents = h.published.filter((p) => p.event.type === "room.updated");
    expect(roomEvents).toHaveLength(2);
  });

  it("과거 메시지(seq < lastSeq) 수정은 대화방 최신 미리보기를 덮어쓰지 않는다", async () => {
    const h = createHarness({ roomLastSeq: 5, editWindowHours: 24 });

    await h.service.editMessage(principalA, roomId, h.message.id, {
      bodyText: "과거 메시지 수정",
    });

    expect(h.saveRoomSpy).not.toHaveBeenCalled();
    expect(h.room.lastMessagePreview).toBe("초기 메시지");
    expect(h.published.filter((p) => p.event.type === "room.updated")).toHaveLength(0);
    expect(h.published.filter((p) => p.event.type === "message.updated")).toHaveLength(2);
  });

  it("타인이 작성한 메시지는 MESSAGE_FORBIDDEN으로 거부한다", async () => {
    const othersMsg = ChatMessage.create({
      id: "00000000-0000-4000-8000-000000000402",
      roomId,
      seq: 1,
      senderType: "user",
      senderUserId: userBId,
      bodyText: "B의 메시지",
      now: createdAt,
    });
    const h = createHarness({ message: othersMsg });

    await expect(
      h.service.editMessage(principalA, roomId, othersMsg.id, { bodyText: "덮어쓰기" }),
    ).rejects.toMatchObject({
      errorCode: MessagingErrorCode.MESSAGE_FORBIDDEN,
    });
    expect(h.saveMessageSpy).not.toHaveBeenCalled();
  });

  it("삭제된 메시지는 MESSAGE_FORBIDDEN으로 거부한다", async () => {
    const deletedMsg = ChatMessage.create({
      id: "00000000-0000-4000-8000-000000000403",
      roomId,
      seq: 1,
      senderType: "user",
      senderUserId: userAId,
      bodyText: "지울 메시지",
      now: createdAt,
    });
    deletedMsg.softDelete(oneHourLater);
    const h = createHarness({ message: deletedMsg });

    await expect(
      h.service.editMessage(principalA, roomId, deletedMsg.id, { bodyText: "수정 시도" }),
    ).rejects.toMatchObject({
      errorCode: MessagingErrorCode.MESSAGE_FORBIDDEN,
    });
    expect(h.saveMessageSpy).not.toHaveBeenCalled();
  });

  it("editWindowHours 초과 시 MESSAGE_FORBIDDEN(시간 안내 포함)으로 거부하고, 0이면 무제한 허용한다", async () => {
    const afterThreeHours = new Date(createdAt.getTime() + 3 * 60 * 60 * 1000 + 1);
    const expiredHarness = createHarness({ now: afterThreeHours, editWindowHours: 3 });

    let caught: unknown;
    try {
      await expiredHarness.service.editMessage(principalA, roomId, expiredHarness.message.id, {
        bodyText: "늦은 수정",
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(BusinessException);
    expect((caught as BusinessException).errorCode).toBe(MessagingErrorCode.MESSAGE_FORBIDDEN);
    expect((caught as BusinessException).message).toContain("3시간");
    expect(expiredHarness.saveMessageSpy).not.toHaveBeenCalled();

    const unlimitedHarness = createHarness({
      now: new Date(createdAt.getTime() + 30 * 24 * 60 * 60 * 1000),
      editWindowHours: 0,
    });
    const updated = await unlimitedHarness.service.editMessage(
      principalA,
      roomId,
      unlimitedHarness.message.id,
      { bodyText: "무제한 수정" },
    );
    expect(updated.bodyText).toBe("무제한 수정");
  });

  it("다른 대화방 메시지 ID는 MESSAGE_NOT_FOUND로 차단한다", async () => {
    const otherRoomMsg = ChatMessage.create({
      id: "00000000-0000-4000-8000-000000000404",
      roomId: otherRoomId,
      seq: 1,
      senderType: "user",
      senderUserId: userAId,
      bodyText: "다른 방 메시지",
      now: createdAt,
    });
    const h = createHarness({ message: otherRoomMsg });

    await expect(
      h.service.editMessage(principalA, roomId, otherRoomMsg.id, { bodyText: "수정" }),
    ).rejects.toMatchObject({
      errorCode: MessagingErrorCode.MESSAGE_NOT_FOUND,
    });
  });

  it("DrizzleChatMessageRepository.saveMessage는 upsert 시 mentionsJson과 editedAt을 함께 갱신한다", async () => {
    let capturedSet: Record<string, unknown> | null = null;
    const fakeDb = {
      insert: () => ({
        values: () => ({
          onConflictDoUpdate: async (arg: { set: Record<string, unknown> }) => {
            capturedSet = arg.set;
          },
        }),
      }),
    };
    const tx = {
      current: () => fakeDb,
      inReadTx: async <T>(fn: () => Promise<T>) => fn(),
      inWriteTx: async <T>(fn: () => Promise<T>) => fn(),
    } as unknown as TxManager;

    const repo = new DrizzleChatMessageRepository(tx);
    const msg = ChatMessage.create({
      id: "m-repo",
      roomId,
      seq: 1,
      senderType: "user",
      senderUserId: userAId,
      bodyText: "초기",
      now: createdAt,
    });
    msg.edit({
      bodyText: "멘션 수정",
      mentions: [{ kind: "user", id: userBId, label: "팀원 B" }],
      now: oneHourLater,
    });

    await repo.saveMessage(msg);
    expect(capturedSet).not.toBeNull();
    expect(capturedSet!.bodyText).toBe("멘션 수정");
    expect(capturedSet!.mentionsJson).toEqual([{ kind: "user", id: userBId, label: "팀원 B" }]);
    expect(capturedSet!.editedAt).toEqual(oneHourLater);
  });
});
