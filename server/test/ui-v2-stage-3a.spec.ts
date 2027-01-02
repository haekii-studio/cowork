import { describe, expect, it } from "vitest";
import { DomainRuleViolation } from "../src/shared/domain/domain-rule-violation";
import { AssistantProfile } from "../src/modules/assistant/domain/profile/assistant-profile";
import { UserInvitation } from "../src/modules/identity/domain/invitation/user-invitation";
import { UserPreferences } from "../src/modules/identity/domain/preferences/user-preferences";
import { Team } from "../src/modules/identity/domain/team/team";
import { User } from "../src/modules/identity/domain/user/user";
import { WorkspaceStorageSettings } from "../src/modules/storage/domain/storage-settings";

describe("ADR-0010 §5 1차 승격 도메인 정책 (0016)", () => {
  const now = new Date("2026-12-26T04:00:00Z");

  it("Team은 유효한 #RRGGBB 색상과 선택형 아이콘을 저장하고 잘못된 색상 변경을 거부한다", () => {
    const team = Team.create({
      id: "team-1",
      slug: "platform",
      name: "플랫폼팀",
      colorHex: "#0d9488",
      icon: "server",
      now,
    });
    expect(team.colorHex).toBe("#0D9488");
    expect(team.icon).toBe("server");

    team.update({ colorHex: "#7c5ce7", icon: null }, now);
    expect(team.colorHex).toBe("#7C5CE7");
    expect(team.icon).toBeNull();

    expect(() => team.update({ colorHex: "invalid" }, now)).toThrow(DomainRuleViolation);
  });

  it("User 선택 필드(전화번호·생년월일·메모)와 UserInvitation teamId를 관리한다", () => {
    const user = User.create({
      id: "user-1",
      email: "dev@haekii.example",
      displayName: "김도윤",
      passwordHash: null,
      role: "member",
      phone: "010-1234-5678",
      birthDate: "1995-03-10",
      note: "초기 메모",
      now,
    });
    expect(user.phone).toBe("010-1234-5678");
    expect(user.birthDate).toBe("1995-03-10");
    expect(user.note).toBe("초기 메모");

    user.updateProfile({ note: "수정된 메모" }, now);
    expect(user.note).toBe("수정된 메모");

    const inv = UserInvitation.create({
      id: "inv-1",
      email: "new@haekii.example",
      role: "member",
      teamId: "team-1",
      invitedBy: "user-1",
      tokenHash: "abc",
      expiresAt: new Date(now.getTime() + 86_400_000),
      now,
    });
    expect(inv.teamId).toBe("team-1");
  });

  it("UserPreferences는 기본 선호값을 생성하고 키워드 중복 제거 및 상태 갱신 시각을 기록한다", () => {
    const prefs = UserPreferences.createDefault("user-1", now);
    expect(prefs.presenceStatus).toBe("online");
    expect(prefs.statusUpdatedAt).toBeNull();

    const later = new Date(now.getTime() + 60_000);
    prefs.update(
      {
        presenceStatus: "dnd",
        statusMessage: "집중 작업",
        notificationPrefs: { keywords: ["장애", "장애", "배포", ""] },
      },
      later,
    );
    expect(prefs.presenceStatus).toBe("dnd");
    expect(prefs.statusMessage).toBe("집중 작업");
    expect(prefs.statusUpdatedAt).toEqual(later);
    expect(prefs.notificationPrefs.keywords).toEqual(["장애", "배포"]);
  });

  it("AssistantProfile 기본 에이전트 이름은 'Fellow 에이전트'이며 ACP 확장 필드를 정규화한다", () => {
    const personal = AssistantProfile.createPersonal({
      id: "bot-personal",
      ownerUserId: "user-1",
      displayName: "김도윤",
      now,
    });
    expect(personal.name).toBe("Fellow 에이전트");
    expect(personal.handle).toBe("@fellow-agent");
    expect(personal.engine).toBe("builtin");

    const bot = AssistantProfile.createBot({
      id: "bot-acp",
      scope: "org",
      ownerUserId: "user-1",
      name: "리뷰 에이전트",
      handle: "Review Bot",
      engine: "claude_code",
      acpEndpoint: "https://acp.example.org",
      thinkingLevel: "높음",
      invokeScope: "지정 팀",
      coreConnections: { knowledge: true, feed: false, memory: true },
      disabledEquipmentKeys: ["skill.a", "skill.a"],
      now,
    });
    expect(bot.handle).toBe("@review-bot");
    expect(bot.engine).toBe("claude_code");
    expect(bot.coreConnections.feed).toBe(false);
    expect(bot.disabledEquipmentKeys).toEqual(["skill.a"]);
  });

  it("WorkspaceStorageSettings는 잘못된 엔드포인트/CDN URL을 거부한다", () => {
    const settings = WorkspaceStorageSettings.createDefault(now);
    expect(settings.driver).toBe("local_cas");

    expect(() =>
      settings.update({ driver: "r2", endpoint: "ftp://invalid" }, "user-1", now),
    ).toThrow(DomainRuleViolation);

    settings.update(
      {
        driver: "r2",
        bucket: "fellow-media",
        endpoint: "https://example.r2.cloudflarestorage.com",
        pathStyle: false,
      },
      "user-1",
      now,
    );
    expect(settings.driver).toBe("r2");
    expect(settings.bucket).toBe("fellow-media");
  });
});
