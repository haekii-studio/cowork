import type { ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Clock } from "../src/shared/domain/clock";
import {
  emitNotificationCreated,
  subscribeNotificationCreated,
} from "../src/shared/security/notification-event.bus";
import { emitSessionRevoked } from "../src/shared/security/session-revocation.bus";
import { parseDeviceAgent } from "../src/modules/identity/domain/session/device-agent.policy";
import { AuthGuard } from "../src/modules/identity/application/session.guard";
import { IdentityErrorCode } from "../src/modules/identity/application/identity.error-code";
import { IdentityFacadeImpl } from "../src/modules/identity/application/identity.facade.impl";
import { REQUIRED_SCOPE_KEY } from "../src/modules/identity/application/auth.decorators";
import type { AuthPrincipal, IdentityFacade, OAuthAccessContext } from "../src/modules/identity/identity.facade";
import { HmacSessionSigner } from "../src/modules/identity/infrastructure/hmac-session-signer";
import { InMemoryWsTicketStore } from "../src/modules/identity/infrastructure/in-memory-ws-ticket.store";

class MutableClock implements Clock {
  constructor(private current: Date) {}

  now(): Date {
    return this.current;
  }

  advanceSeconds(seconds: number): void {
    this.current = new Date(this.current.getTime() + seconds * 1000);
  }
}

function createHttpContext(headers: Record<string, string | undefined>): {
  context: ExecutionContext;
  request: { headers: Record<string, string | undefined>; cookies: Record<string, string>; ip: string; principal?: AuthPrincipal };
} {
  const request: {
    headers: Record<string, string | undefined>;
    cookies: Record<string, string>;
    ip: string;
    principal?: AuthPrincipal;
  } = {
    headers,
    cookies: {},
    ip: "127.0.0.1",
  };
  const context = {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
    getHandler: () => ({}),
    getClass: () => class Dummy {},
  } as unknown as ExecutionContext;
  return { context, request };
}

describe("데스크톱 Bearer 세션 · 단기 WS 티켓 · 알림 버스", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("HmacSessionSigner는 fellow_ses_ 신규 발급 및 레거시 cowork_ses_ · coop_ses_ Bearer 토큰을 호환 검증한다", () => {
    const signer = new HmacSessionSigner();
    const now = new Date("2026-12-26T09:00:00.000Z");

    const issued = signer.signBearer("user-1", "sess-1", now);
    expect(issued.token.startsWith("fellow_ses_")).toBe(true);
    expect(HmacSessionSigner.isBearerSessionToken(issued.token)).toBe(true);
    expect(HmacSessionSigner.isBearerSessionToken("fellow_pat_abc")).toBe(false);
    expect(HmacSessionSigner.isBearerSessionToken("cowork_pat_abc")).toBe(false);
    expect(HmacSessionSigner.isBearerSessionToken("den_pat_abc")).toBe(false);

    const verified = signer.verify(issued.token, now);
    expect(verified?.uid).toBe("user-1");
    expect(verified?.sid).toBe("sess-1");
    expect(issued.expiresAt.getTime()).toBeGreaterThan(now.getTime());

    // 레거시 cowork_ses_ · coop_ses_ 접두사 토큰 하위 호환 검증
    const legacyCoworkToken = `cowork_ses_${issued.token.slice("fellow_ses_".length)}`;
    expect(HmacSessionSigner.isBearerSessionToken(legacyCoworkToken)).toBe(true);
    expect(signer.verify(legacyCoworkToken, now)?.uid).toBe("user-1");
    const legacyCoopToken = `coop_ses_${issued.token.slice("fellow_ses_".length)}`;
    expect(HmacSessionSigner.isBearerSessionToken(legacyCoopToken)).toBe(true);
    expect(signer.verify(legacyCoopToken, now)?.uid).toBe("user-1");

    // 레거시 cowork_session · den_session 쿠키 폴백 검증
    expect(
      HmacSessionSigner.readSessionCookie({
        fellow_session: "new",
        cowork_session: "mid",
        den_session: "old",
      }),
    ).toBe("new");
    expect(
      HmacSessionSigner.readSessionCookie({ cowork_session: "mid", den_session: "old" }),
    ).toBe("mid");
    expect(HmacSessionSigner.readSessionCookie({ den_session: "old" })).toBe("old");

    const afterExpiry = new Date(issued.expiresAt.getTime() + 1000);
    expect(signer.verify(issued.token, afterExpiry)).toBeNull();
  });

  it("InMemoryWsTicketStore는 1회 소비·TTL 만료·세션 폐기 연동을 보장한다", () => {
    const clock = new MutableClock(new Date("2026-12-26T09:00:00.000Z"));
    const store = new InMemoryWsTicketStore(clock);
    store.onModuleInit();

    try {
      const first = store.issue({
        userId: "user-1",
        authType: "session",
        sessionId: "sess-1",
        patId: null,
      });
      expect(first.ticket.startsWith(InMemoryWsTicketStore.TICKET_PREFIX)).toBe(true);
      expect(first.expiresInSeconds).toBe(30);

      const consumed = store.consume(first.ticket);
      expect(consumed?.userId).toBe("user-1");
      expect(consumed?.sessionId).toBe("sess-1");
      expect(store.consume(first.ticket)).toBeNull();

      const expiring = store.issue({
        userId: "user-1",
        authType: "session",
        sessionId: "sess-1",
        patId: null,
      });
      clock.advanceSeconds(31);
      expect(store.consume(expiring.ticket)).toBeNull();

      const revokedTarget = store.issue({
        userId: "user-1",
        authType: "session",
        sessionId: "sess-revoked",
        patId: null,
      });
      const surviving = store.issue({
        userId: "user-1",
        authType: "session",
        sessionId: "sess-alive",
        patId: null,
      });
      emitSessionRevoked({ userId: "user-1", sessionId: "sess-revoked" });
      expect(store.consume(revokedTarget.ticket)).toBeNull();
      expect(store.consume(surviving.ticket)?.sessionId).toBe("sess-alive");
    } finally {
      store.onModuleDestroy();
    }
  });

  it("AuthGuard는 Bearer 토큰을 authenticateBearerToken으로 위임한다", async () => {
    const principal: AuthPrincipal = {
      userId: "user-1",
      email: "dev@example.org",
      displayName: "개발자",
      role: "member",
      authType: "session",
      sessionId: "sess-1",
      scopes: [],
      allowedProjectIds: null,
    };
    const authenticateBearerToken = vi.fn().mockResolvedValue(principal);
    const identity = { authenticateBearerToken } as unknown as IdentityFacade;
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(undefined),
    } as unknown as Reflector;
    const guard = new AuthGuard(identity, reflector);

    const { context, request } = createHttpContext({
      authorization: "Bearer fellow_ses_fake.sig",
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(authenticateBearerToken).toHaveBeenCalledWith("fellow_ses_fake.sig", "127.0.0.1");
    expect(request.principal).toBe(principal);
  });

  it("AuthGuard는 authType이 oauth인 주체에도 @RequireScope를 검증한다", async () => {
    const basePrincipal: AuthPrincipal = {
      userId: "user-oauth",
      email: "oauth@example.org",
      displayName: "OAuth User",
      role: "member",
      authType: "oauth",
      oauthClientId: "fellow_mcp_123",
      scopes: ["catalog:read"],
      allowedProjectIds: null,
    };
    const reflector = {
      getAllAndOverride: vi.fn().mockImplementation((key: string) =>
        key === REQUIRED_SCOPE_KEY ? "catalog:write" : undefined,
      ),
    } as unknown as Reflector;

    const deniedIdentity = {
      authenticateBearerToken: vi.fn().mockResolvedValue(basePrincipal),
    } as unknown as IdentityFacade;
    const deniedGuard = new AuthGuard(deniedIdentity, reflector);
    const deniedCtx = createHttpContext({ authorization: "Bearer den_oa_no_write" });
    await expect(deniedGuard.canActivate(deniedCtx.context)).rejects.toMatchObject({
      errorCode: IdentityErrorCode.INSUFFICIENT_SCOPE,
    });

    const allowedIdentity = {
      authenticateBearerToken: vi.fn().mockResolvedValue({
        ...basePrincipal,
        scopes: ["catalog:read", "catalog:write"],
      }),
    } as unknown as IdentityFacade;
    const allowedGuard = new AuthGuard(allowedIdentity, reflector);
    const allowedCtx = createHttpContext({ authorization: "Bearer den_oa_with_write" });
    await expect(allowedGuard.canActivate(allowedCtx.context)).resolves.toBe(true);
  });

  it("IdentityFacadeImpl.authenticateBearerToken은 OAuth 액세스 토큰을 AuthPrincipal로 변환하고 허용 스코프만 남긴다", async () => {
    const oauthCtx: OAuthAccessContext = {
      tokenId: "tok-1",
      grantId: "gr-1",
      clientId: "fellow_mcp_cli",
      appSlug: "fellow-cli",
      userId: "user-1",
      email: "dev@example.org",
      displayName: "개발자",
      title: "Engineer",
      role: "owner",
      roleIds: ["r-1"],
      roles: ["owner"],
      permissions: ["knowledge.write"],
      primaryTeamId: null,
      primaryTeamSlug: null,
      teamIds: [],
      groups: ["owner"],
      scopes: ["identity:read", "catalog:read", "catalog:write", "projects:write", "files:read"],
      allowedProjectIds: ["11111111-1111-4111-8111-111111111111"],
    };
    const facade = new IdentityFacadeImpl(
      { authenticateSession: vi.fn() } as never,
      { authenticatePat: vi.fn().mockResolvedValue(null) } as never,
      {} as never,
      {} as never,
      {} as never,
      { verifyAccessToken: vi.fn().mockResolvedValue(oauthCtx) } as never,
      {} as never,
      {} as never,
    );

    const principal = await facade.authenticateBearerToken("den_oa_sample_token", "127.0.0.1");
    expect(principal).toEqual({
      userId: "user-1",
      email: "dev@example.org",
      displayName: "개발자",
      title: "Engineer",
      role: "owner",
      roleIds: ["r-1"],
      roleSlugs: ["owner"],
      permissions: ["knowledge.write"],
      authType: "oauth",
      oauthClientId: "fellow_mcp_cli",
      scopes: ["catalog:read", "catalog:write", "projects:write"],
      allowedProjectIds: ["11111111-1111-4111-8111-111111111111"],
    });
  });

  it("parseDeviceAgent는 Fellow Desktop 및 레거시 Cowork Desktop User-Agent를 OS별로 식별한다", () => {
    const win = parseDeviceAgent("Fellow Desktop/0.1.0 (win32)");
    expect(win.deviceType).toBe("desktop");
    expect(win.os).toBe("Windows");
    expect(win.browser).toBe("Fellow Desktop");
    expect(win.defaultDeviceName).toBe("Windows · Fellow Desktop");

    const mac = parseDeviceAgent("Cowork Desktop/0.1.0 (darwin)");
    expect(mac.os).toBe("macOS");
    expect(mac.defaultDeviceName).toBe("macOS · Fellow Desktop");
  });

  it("notification-event.bus는 개별 리스너 예외를 격리하고 다른 구독자에게 전달한다", () => {
    const received: string[] = [];
    const unsubBad = subscribeNotificationCreated(() => {
      throw new Error("boom");
    });
    const unsubGood = subscribeNotificationCreated((event) => {
      received.push(`${event.userId}:${event.notification.id}`);
    });

    try {
      emitNotificationCreated({
        userId: "user-1",
        notification: {
          id: "notif-1",
          appSlug: "messaging",
          title: "새 멘션",
          body: "확인해 주세요",
          deepLinkPath: "/messages/room-1",
          readAt: null,
          createdAt: "2026-12-26T09:00:00.000Z",
        },
      });
      expect(received).toEqual(["user-1:notif-1"]);
    } finally {
      unsubBad();
      unsubGood();
    }
  });
});
