import { describe, expect, it } from "vitest";
import { DomainRuleViolation } from "../src/shared/domain/domain-rule-violation";
import { WorkspaceMessagingPolicy } from "../src/modules/messaging/domain/policy/workspace-messaging-policy";
import { ChatRoom } from "../src/modules/messaging/domain/room/chat-room";
import { ChatRoomMember } from "../src/modules/messaging/domain/room/chat-room-member";

describe("ADR-0010 §5 2차 승격 도메인 정책 (0017)", () => {
  const now = new Date("2026-12-26T05:00:00Z");

  it("ChatRoom은 roomType·에이전트 오버라이드·보존 기간을 관리하고 보관/복원한다", () => {
    const room = ChatRoom.createGroup({
      id: "room-1",
      name: "제품-런칭",
      roomType: "channel_private",
      createdByUserId: "user-1",
      now,
    });
    expect(room.roomType).toBe("channel_private");
    expect(room.approvalPolicy).toBe("read_auto");
    expect(room.retentionDays).toBe(0);

    room.updateSettings(
      {
        roomType: "channel_public",
        defaultBotIds: ["bot-1", "bot-1"],
        overrideModel: "claude-sonnet-4-5",
        overrideThinking: "높음",
        approvalPolicy: "ask_all",
        retentionDays: 90,
      },
      now,
    );
    expect(room.roomType).toBe("channel_public");
    expect(room.defaultBotIds).toEqual(["bot-1"]);
    expect(room.overrideModel).toBe("claude-sonnet-4-5");
    expect(room.overrideThinking).toBe("높음");
    expect(room.approvalPolicy).toBe("ask_all");
    expect(room.retentionDays).toBe(90);

    room.archive(now);
    expect(room.archivedAt).toEqual(now);
    room.unarchive(now);
    expect(room.archivedAt).toBeNull();
  });

  it("ChatRoomMember는 notifyMode와 muted를 상호 동기화하고 hidden 상태를 갱신한다", () => {
    const member = ChatRoomMember.createUser({
      id: "mem-1",
      roomId: "room-1",
      userId: "user-1",
      role: "member",
      now,
    });
    expect(member.notifyMode).toBe("mentions");
    expect(member.muted).toBe(false);
    expect(member.hidden).toBe(false);

    member.updatePreferences({ notifyMode: "mute", hidden: true });
    expect(member.notifyMode).toBe("mute");
    expect(member.muted).toBe(true);
    expect(member.hidden).toBe(true);

    member.updatePreferences({ muted: false });
    expect(member.muted).toBe(false);
    expect(member.notifyMode).toBe("mentions");
  });

  it("WorkspaceMessagingPolicy는 예산·첨부 한도 범위를 검증한다", () => {
    const policy = WorkspaceMessagingPolicy.createDefault(now);
    expect(policy.monthlyBudgetUsd).toBe(250);
    expect(policy.approvalRoles).toEqual(["소유자", "관리자"]);

    expect(() => policy.update({ monthlyBudgetUsd: 5 }, "user-1", now)).toThrow(
      DomainRuleViolation,
    );
    expect(() => policy.update({ maxAttachmentMb: 900 }, "user-1", now)).toThrow(
      DomainRuleViolation,
    );

    policy.update(
      {
        defaultChannelIds: ["ch-1", "ch-1"],
        editWindowHours: 1,
        maxAttachmentMb: 50,
        linkPreviewEnabled: false,
        approvalRoles: ["소유자", "관리자", "관리자"],
        monthlyBudgetUsd: 500,
        allowModelOverride: false,
      },
      "user-1",
      now,
    );
    expect(policy.defaultChannelIds).toEqual(["ch-1"]);
    expect(policy.editWindowHours).toBe(1);
    expect(policy.maxAttachmentMb).toBe(50);
    expect(policy.linkPreviewEnabled).toBe(false);
    expect(policy.approvalRoles).toEqual(["소유자", "관리자"]);
    expect(policy.monthlyBudgetUsd).toBe(500);
    expect(policy.allowModelOverride).toBe(false);
  });
});
