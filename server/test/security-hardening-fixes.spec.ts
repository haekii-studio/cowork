import { describe, expect, it, vi } from "vitest";
import { FixedClock } from "../src/shared/domain/clock";
import { escapeLikePattern } from "../src/shared/persistence/escape-like";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { GitFeedFetcherImpl } from "../src/modules/catalog/infrastructure/git-feed.fetcher.impl";
import { GitHostClientImpl } from "../src/modules/catalog/infrastructure/git-host.client.impl";
import { AuthService } from "../src/modules/identity/application/auth/auth.service";
import { InvitationService } from "../src/modules/identity/application/invitation/invitation.service";
import { OAuthService } from "../src/modules/identity/application/oauth/oauth.service";
import { IdentityErrorCode } from "../src/modules/identity/application/identity.error-code";
import { OAuthClient } from "../src/modules/identity/domain/oauth/oauth-client";
import { OAuthGrant } from "../src/modules/identity/domain/oauth/oauth-grant";
import { OAuthToken } from "../src/modules/identity/domain/oauth/oauth-token";
import { computeS256Challenge, sha256Hex } from "../src/modules/identity/domain/oauth/pkce.policy";
import { AuthOtp } from "../src/modules/identity/domain/otp/auth-otp";
import { Role } from "../src/modules/identity/domain/role/role";
import { PersonalAccessToken } from "../src/modules/identity/domain/token/personal-access-token";
import { User } from "../src/modules/identity/domain/user/user";
import { HmacSessionSigner } from "../src/modules/identity/infrastructure/hmac-session-signer";
import { InMemoryWsTicketStore } from "../src/modules/identity/infrastructure/in-memory-ws-ticket.store";
import { RoomsService } from "../src/modules/messaging/application/rooms/rooms.service";
import { MessagingErrorCode } from "../src/modules/messaging/application/messaging.error-code";
import { ChatRoom } from "../src/modules/messaging/domain/room/chat-room";
import { ChatRoomMember } from "../src/modules/messaging/domain/room/chat-room-member";
import { BotSchedule } from "../src/modules/messaging/domain/schedule/bot-schedule";

const NOW = new Date("2026-12-26T12:00:00.000Z");

function makeFakeTx(): TxManager {
  return {
    inWriteTx: async <T>(fn: () => Promise<T>) => fn(),
    inReadTx: async <T>(fn: () => Promise<T>) => fn(),
    current: () => ({}) as never,
  };
}

describe("백엔드 보안 · 정합성 수정 회귀 테스트", () => {
  it("escapeLikePattern은 백슬래시·퍼센트·언더스코어를 이스케이프한다", () => {
    expect(escapeLikePattern("a%b_c\\d")).toBe("a\\%b\\_c\\\\d");
    expect(escapeLikePattern("normal-text")).toBe("normal-text");
  });

  it("verifyMfaLogin은 OTP 불일치 시 실패 횟수를 저장(커밋)한 뒤 예외를 발생시킨다", async () => {
    const user = User.create({
      id: "00000000-0000-4000-8000-000000000011",
      email: "mfa@example.com",
      displayName: "MFA User",
      passwordHash: "hash",
      role: "member",
      now: NOW,
    });
    const otp = AuthOtp.create({
      id: "00000000-0000-4000-8000-000000000012",
      email: user.email,
      codeHash: sha256Hex(`${user.email}:123456`),
      purpose: "login",
      now: NOW,
    });

    let committed = false;
    let savedAttempts = 0;
    const tx: TxManager = {
      inWriteTx: async <T>(fn: () => Promise<T>) => {
        const res = await fn();
        committed = true;
        return res;
      },
      inReadTx: async <T>(fn: () => Promise<T>) => fn(),
      current: () => ({}) as never,
    };

    const signer = new HmacSessionSigner();
    const mfaToken = signer.signMfaChallenge(user.id, user.email, NOW);
    const service = new AuthService(
      { findById: async () => user } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {
        findLatestActive: async () => otp,
        save: async (updated: AuthOtp) => {
          savedAttempts = updated.attempts;
        },
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      tx,
      new FixedClock(NOW),
      signer,
      new InMemoryWsTicketStore(new FixedClock(NOW)),
    );

    await expect(
      service.verifyMfaLogin(mfaToken, "000000", {
        deviceId: "dev-1",
        userAgent: "vitest",
        ipAddress: "127.0.0.1",
      }),
    ).rejects.toMatchObject({ errorCode: IdentityErrorCode.INVALID_OTP });

    expect(committed).toBe(true);
    expect(savedAttempts).toBe(1);
  });

  it("consumeWsTicket은 PAT 유효성을 검증하고 실제 scopes·allowedProjectIds를 주입한다", async () => {
    const user = User.create({
      id: "00000000-0000-4000-8000-000000000021",
      email: "pat@example.com",
      displayName: "PAT User",
      passwordHash: "hash",
      role: "member",
      now: NOW,
    });
    const activePat = PersonalAccessToken.create({
      id: "00000000-0000-4000-8000-000000000022",
      userId: user.id,
      name: "scoped",
      tokenPrefix: "fellow_pat_test1",
      tokenHash: "h1",
      scopes: ["ontology:read"],
      allowedProjectIds: ["00000000-0000-4000-8000-000000000099"],
      expiresAt: new Date(NOW.getTime() + 60_000),
      now: NOW,
    });
    const expiredPat = PersonalAccessToken.create({
      id: "00000000-0000-4000-8000-000000000023",
      userId: user.id,
      name: "expired",
      tokenPrefix: "fellow_pat_test2",
      tokenHash: "h2",
      scopes: ["ontology:read"],
      allowedProjectIds: null,
      expiresAt: new Date(NOW.getTime() - 1_000),
      now: NOW,
    });
    const pats = new Map<string, PersonalAccessToken>([
      [activePat.id, activePat],
      [expiredPat.id, expiredPat],
    ]);

    const store = new InMemoryWsTicketStore(new FixedClock(NOW));
    const service = new AuthService(
      { findById: async () => user } as never,
      { listRolesByUserId: async () => [] } as never,
      {} as never,
      {} as never,
      {} as never,
      { findById: async (id: string) => pats.get(id) ?? null } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      makeFakeTx(),
      new FixedClock(NOW),
      new HmacSessionSigner(),
      store,
    );

    const activeTicket = store.issue({
      userId: user.id,
      authType: "pat",
      sessionId: null,
      patId: activePat.id,
    });
    const resolved = await service.consumeWsTicket(activeTicket.ticket);
    expect(resolved?.scopes).toEqual(["ontology:read"]);
    expect(resolved?.allowedProjectIds).toEqual(["00000000-0000-4000-8000-000000000099"]);

    const expiredTicket = store.issue({
      userId: user.id,
      authType: "pat",
      sessionId: null,
      patId: expiredPat.id,
    });
    expect(await service.consumeWsTicket(expiredTicket.ticket)).toBeNull();
  });

  it("OAuthService.exchangeToken은 비동적(confidential) 클라이언트도 client_secret 누락 시 거부한다", async () => {
    const user = User.create({
      id: "00000000-0000-4000-8000-000000000031",
      email: "oauth@example.com",
      displayName: "OAuth User",
      passwordHash: "hash",
      role: "member",
      now: NOW,
    });
    const client = OAuthClient.create({
      id: "00000000-0000-4000-8000-000000000032",
      clientId: "static_conf_client",
      clientSecretHash: sha256Hex("top-secret"),
      appSlug: "demo-app",
      name: "Demo App",
      redirectUris: ["https://demo.example.com/cb"],
      allowedOrigins: ["https://demo.example.com"],
      allowedScopes: ["identity:read"],
      tokenEndpointAuthMethod: "client_secret_post",
      isDynamic: false,
      now: NOW,
    });
    const grant = OAuthGrant.create({
      id: "00000000-0000-4000-8000-000000000033",
      userId: user.id,
      clientId: client.clientId,
      approvedScopes: ["identity:read"],
      now: NOW,
    });
    const verifier = "v".repeat(64);
    const rawCode = "code-123";
    const codeToken = OAuthToken.create({
      id: "00000000-0000-4000-8000-000000000034",
      grantId: grant.id,
      tokenType: "code",
      tokenHash: sha256Hex(rawCode),
      scopes: ["identity:read"],
      pkceChallenge: computeS256Challenge(verifier),
      pkceMethod: "S256",
      redirectUri: "https://demo.example.com/cb",
      expiresAt: new Date(NOW.getTime() + 60_000),
      now: NOW,
    });

    const service = new OAuthService(
      {
        findClientByClientId: async () => client,
        findTokenByHash: async () => codeToken,
        findGrantById: async () => grant,
        saveToken: async () => undefined,
      } as never,
      { findById: async () => user } as never,
      {} as never,
      {} as never,
      makeFakeTx(),
      new FixedClock(NOW),
    );

    await expect(
      service.exchangeToken({
        grant_type: "authorization_code",
        client_id: client.clientId,
        code: rawCode,
        code_verifier: verifier,
        redirect_uri: "https://demo.example.com/cb",
      }),
    ).rejects.toMatchObject({ errorCode: IdentityErrorCode.OAUTH_INVALID_GRANT });
  });

  it("InvitationService.createInvitation은 비-owner 관리자의 권한 상승 초대를 차단한다", async () => {
    const adminRole = Role.create({
      id: "role-admin",
      slug: "admin",
      name: "Admin",
      isSystem: true,
      permissions: ["directory.manage", "audit.read"],
      now: NOW,
    });
    const service = new InvitationService(
      { findPendingByEmail: async () => null, save: async () => undefined } as never,
      { findByEmail: async () => null } as never,
      {
        findByIds: async () => [adminRole],
        findBySlug: async () => adminRole,
        findById: async () => adminRole,
      } as never,
      {} as never,
      {} as never,
      {} as never,
      { send: async () => ({ delivered: false }) } as never,
      makeFakeTx(),
      new FixedClock(NOW),
      new HmacSessionSigner(),
    );

    await expect(
      service.createInvitation(
        {
          userId: "actor-1",
          email: "subadmin@example.com",
          displayName: "Sub Admin",
          role: "admin",
          permissions: ["directory.manage"],
          authType: "session",
          scopes: [],
          allowedProjectIds: null,
        },
        { email: "new@example.com", role: "admin", expiresInDays: 7 },
      ),
    ).rejects.toMatchObject({ errorCode: IdentityErrorCode.PRIVILEGE_ESCALATION_DENIED });
  });

  it("GitFeedFetcherImpl은 선행 대시 gitRef와 사설 URL을 차단한다", async () => {
    const fetcher = new GitFeedFetcherImpl();
    await expect(
      fetcher.fetchSkills({
        sourceSlug: "test",
        repoUrl: "http://127.0.0.1:8080/repo.git",
        gitRef: "main",
        paths: ["skills"],
      }),
    ).rejects.toThrow("허용되지 않습니다");

    await expect(
      fetcher.fetchSkills({
        sourceSlug: "test",
        repoUrl: "https://1.1.1.1/repo.git",
        gitRef: "--upload-pack=evil",
        paths: ["skills"],
      }),
    ).rejects.toThrow("유효하지 않은 Git 브랜치/태그 이름");
  });

  it("GitHostClientImpl은 origin 불일치 cloneUrl과 사내망 허용 시에도 메타데이터 IP를 차단한다", async () => {
    const client = new GitHostClientImpl();
    await expect(
      client.fetchRepositoryAssets({
        provider: "gitlab",
        authMethod: "pat",
        baseUrl: "https://1.1.1.1",
        token: "tok",
        allowPrivateNetwork: false,
        repoFullName: "org/repo",
        cloneUrl: "https://8.8.8.8/org/repo.git",
        branch: "main",
      }),
    ).rejects.toThrow("일치하지 않습니다");

    await expect(
      client.fetchRepositoryAssets({
        provider: "gitea",
        authMethod: "pat",
        baseUrl: "http://10.0.0.5",
        token: "tok",
        allowPrivateNetwork: true,
        repoFullName: "org/repo",
        cloneUrl: "http://169.254.169.254/org/repo.git",
        branch: "main",
      }),
    ).rejects.toThrow("메타데이터");
  });

  it("RoomsService.updateRoom은 일반 참여자의 설정·보관 변경을 차단하고, 보관 시 실제 방 정보를 반환한다", async () => {
    const room = ChatRoom.createGroup({
      id: "00000000-0000-4000-8000-000000000050",
      name: "개발 채널",
      description: "실제 설명",
      createdByUserId: "owner-1",
      now: NOW,
    });
    room.recordMessage(7, "최근 메시지", NOW);
    const member = ChatRoomMember.createUser({
      id: "mem-1",
      roomId: room.id,
      userId: "user-member",
      role: "member",
      now: NOW,
    });
    const ownerMember = ChatRoomMember.createUser({
      id: "mem-2",
      roomId: room.id,
      userId: "owner-1",
      role: "owner",
      now: NOW,
    });
    const members = [ownerMember, member];

    const service = new RoomsService(
      {
        findById: async () => room,
        findActiveUserMember: async (_rid: string, uid: string) =>
          members.find((m) => m.userId === uid) ?? null,
        saveMember: async () => undefined,
        saveRoom: async () => undefined,
        listActiveMembers: async () => members,
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { publishToUsers: vi.fn() } as never,
      {
        resolveActors: async () => ({ users: new Map(), bots: new Map() }),
        toRoomSummaryView: ({ room: r }: { room: ChatRoom }) => ({
          id: r.id,
          kind: r.kind,
          roomType: r.roomType,
          title: r.name,
          description: r.description,
          primaryBotId: r.primaryBotId,
          defaultBotIds: [...r.defaultBotIds],
          overrideModel: r.overrideModel,
          overrideThinking: r.overrideThinking,
          approvalPolicy: r.approvalPolicy,
          retentionDays: r.retentionDays,
          avatarLabel: r.name.slice(0, 1),
          avatarShape: null,
          avatarColor: null,
          avatarUrl: null,
          isDefaultPersonalBot: false,
          memberCount: 2,
          botCount: 0,
          lastSeq: r.lastSeq,
          contextResetSeq: r.contextResetSeq,
          lastReadSeq: 0,
          unreadCount: r.lastSeq,
          pinned: false,
          muted: false,
          notifyMode: "mentions",
          hidden: false,
          archived: r.archivedAt !== null,
          lastMessagePreview: r.lastMessagePreview,
          lastMessageAt: r.lastMessageAt.toISOString(),
          peerUserId: null,
        }),
        toMemberViews: () => [],
      } as never,
      makeFakeTx(),
      new FixedClock(NOW),
    );

    await expect(
      service.updateRoom(
        {
          userId: "user-member",
          email: "m@example.com",
          displayName: "Member",
          role: "member",
          authType: "session",
          scopes: [],
          allowedProjectIds: null,
        },
        room.id,
        { archived: true },
      ),
    ).rejects.toMatchObject({ errorCode: MessagingErrorCode.ROOM_FORBIDDEN });

    const archivedView = await service.updateRoom(
      {
        userId: "owner-1",
        email: "o@example.com",
        displayName: "Owner",
        role: "member",
        authType: "session",
        scopes: [],
        allowedProjectIds: null,
      },
      room.id,
      { archived: true },
    );
    expect(archivedView.archived).toBe(true);
    expect(archivedView.title).toBe("개발 채널");
    expect(archivedView.description).toBe("실제 설명");
    expect(archivedView.lastSeq).toBe(7);
    expect(archivedView.lastMessagePreview).toBe("최근 메시지");
  });

  it("BotSchedule.recordManualRunResult는 1회성 예약의 enabled와 nextRunAt을 유지한다", () => {
    const runAt = new Date(NOW.getTime() + 3_600_000);
    const schedule = BotSchedule.create({
      id: "sched-1",
      roomId: "room-1",
      botId: "bot-1",
      ownerUserId: "user-1",
      title: "1회 알림",
      prompt: "보고해줘",
      scheduleKind: "once",
      runAt,
      now: NOW,
    });

    schedule.recordManualRunResult({ status: "ok", now: NOW });
    expect(schedule.enabled).toBe(true);
    expect(schedule.nextRunAt?.toISOString()).toBe(runAt.toISOString());
    expect(schedule.lastStatus).toBe("ok");
    expect(schedule.lastRunAt?.toISOString()).toBe(NOW.toISOString());
  });
});
