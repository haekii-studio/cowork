import "reflect-metadata";
import fastifyCookie from "@fastify/cookie";
import { Test } from "@nestjs/testing";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CLOCK_TOKEN, FixedClock } from "../src/shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../src/shared/persistence/database.tokens";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { ProblemDetailsExceptionFilter } from "../src/shared/web/problem-details.filter";
import { registerTraceIdHook } from "../src/shared/web/trace-id.context";
import { CATALOG_FACADE_TOKEN, type CatalogFacade } from "../src/modules/catalog";
import {
  IDENTITY_FACADE_TOKEN,
  type AuthPrincipal,
  type IdentityFacade,
} from "../src/modules/identity";
import { OAuthProtocolController } from "../src/modules/identity/application/oauth/oauth-protocol.controller";
import { OAuthService } from "../src/modules/identity/application/oauth/oauth.service";
import type { OAuthClient } from "../src/modules/identity/domain/oauth/oauth-client";
import type { OAuthGrant } from "../src/modules/identity/domain/oauth/oauth-grant";
import type { OAuthToken } from "../src/modules/identity/domain/oauth/oauth-token";
import { OAUTH_REPOSITORY_TOKEN, type OAuthRepository } from "../src/modules/identity/domain/oauth/oauth.repository";
import { computeS256Challenge } from "../src/modules/identity/domain/oauth/pkce.policy";
import { ROLE_REPOSITORY_TOKEN, type RoleRepository } from "../src/modules/identity/domain/role/role.repository";
import { TEAM_REPOSITORY_TOKEN, type TeamRepository } from "../src/modules/identity/domain/team/team.repository";
import { User } from "../src/modules/identity/domain/user/user";
import { USER_REPOSITORY_TOKEN, type UserRepository } from "../src/modules/identity/domain/user/user.repository";
import {
  MCP_AUDIT_REPOSITORY_TOKEN,
  type McpAuditRepository,
} from "../src/modules/mcp/application/mcp-audit.repository";
import { McpController } from "../src/modules/mcp/application/mcp.controller";
import { McpGuardService } from "../src/modules/mcp/application/mcp-guard.service";
import { McpServerFactory } from "../src/modules/mcp/application/mcp-server.factory";
import { ONTOLOGY_FACADE_TOKEN, type OntologyFacade } from "../src/modules/ontology";

const NOW = new Date("2026-12-26T05:00:00.000Z");
const USER_ID = "00000000-0000-4000-8000-000000000100";

describe("Phase 3 (B): Remote MCP OAuth 2.1 (PKCE · RFC 9728/8414 · RFC 7591 DCR)", () => {
  let app: NestFastifyApplication;
  let oauthService: OAuthService;

  const testUser = User.create({
    id: USER_ID,
    email: "dev@example.com",
    displayName: "Dev User",
    passwordHash: "hash",
    role: "owner",
    now: NOW,
  });
  const principal: AuthPrincipal = {
    userId: USER_ID,
    email: "dev@example.com",
    displayName: "Dev User",
    role: "owner",
    authType: "session",
    scopes: ["mcp:read", "ontology:read"],
    allowedProjectIds: null,
  };

  beforeAll(async () => {
    const clients = new Map<string, OAuthClient>();
    const grants = new Map<string, OAuthGrant>();
    const tokens = new Map<string, OAuthToken>();

    const oauthRepo: OAuthRepository = {
      findClientByClientId: async (clientId) =>
        Array.from(clients.values()).find((c) => c.clientId === clientId) ?? null,
      findClientsByClientIds: async (clientIds) => {
        const idSet = new Set(clientIds);
        return Array.from(clients.values()).filter((c) => idSet.has(c.clientId));
      },
      findClientByAppSlug: async (slug) =>
        Array.from(clients.values()).find((c) => c.appSlug === slug) ?? null,
      saveClient: async (client) => {
        clients.set(client.id, client);
      },
      findActiveGrant: async (userId, clientId) =>
        Array.from(grants.values()).find(
          (g) => g.userId === userId && g.clientId === clientId && g.isActive(),
        ) ?? null,
      findGrantById: async (grantId) => grants.get(grantId) ?? null,
      listActiveGrantsByUserId: async (userId) =>
        Array.from(grants.values()).filter((g) => g.userId === userId && g.isActive()),
      saveGrant: async (grant) => {
        grants.set(grant.id, grant);
      },
      findTokenByHash: async (hash) =>
        Array.from(tokens.values()).find((t) => t.tokenHash === hash) ?? null,
      saveToken: async (token) => {
        tokens.set(token.id, token);
      },
      revokeTokensByGrantId: async (grantId, now) => {
        for (const t of tokens.values()) {
          if (t.grantId === grantId) t.revoke(now);
        }
      },
      revokeAllByUserId: async () => undefined,
    };

    const userRepo = {
      findById: async (id: string) => (id === USER_ID ? testUser : null),
    } as unknown as UserRepository;
    const roleRepo = { listRolesByUserId: async () => [] } as unknown as RoleRepository;
    const teamRepo = {
      listMembershipsByUserId: async () => [],
      listActive: async () => [],
    } as unknown as TeamRepository;

    const fakeTx: TxManager = {
      inWriteTx: async <T>(fn: () => Promise<T>) => fn(),
      inReadTx: async <T>(fn: () => Promise<T>) => fn(),
      current: () => ({}) as never,
    };

    const clock = new FixedClock(NOW);
    oauthService = new OAuthService(oauthRepo, userRepo, roleRepo, teamRepo, fakeTx, clock);

    const identityFacade = {
      authenticatePat: async () => null,
      authenticateSessionToken: async () => null,
      verifyOAuthAccessToken: (raw: string) => oauthService.verifyAccessToken(raw),
    } as unknown as IdentityFacade;

    const ontologyFacade = {
      getEntityByKey: async (key: string) =>
        key === "product.coop"
          ? {
              id: "00000000-0000-4000-8000-000000000300",
              entityKey: "product.coop",
              namespace: "product",
              domainGroup: "products",
              title: "Cowork",
              summary: "AI 워크스페이스",
              status: "verified",
              pinned: true,
              validFrom: null,
              validTo: null,
              attributes: { name: "Cowork" },
              currentRevisionNo: 1,
              outgoingRelations: [],
              incomingRelations: [],
              createdAt: NOW.toISOString(),
              updatedAt: NOW.toISOString(),
            }
          : null,
      searchEntities: async () => ({ items: [], nextCursor: null }),
      getProjectContext: async () => ({
        product: null,
        policies: [],
        relatedDomains: [],
        relatedSecrets: [],
      }),
      getPinnedSummary: async () => ({
        asOf: NOW.toISOString(),
        markdown: "",
        items: [],
        totalPinnedCount: 0,
        truncated: false,
      }),
      getReviewCandidates: async () => ({
        asOf: NOW.toISOString(),
        expiringWithinDays: 14,
        duplicates: [],
        conflicts: [],
        expiringSoon: [],
        totalCount: 0,
      }),
      supersedeEntity: async ({ oldEntityKey, newEntityKey }: { oldEntityKey: string; newEntityKey: string }) => {
        throw new Error(`stub ${oldEntityKey} -> ${newEntityKey}`);
      },
    } as unknown as OntologyFacade;

    const catalogFacade = {} as CatalogFacade;
    const auditRepo: McpAuditRepository = {
      record: async () => undefined,
      listRecent: async () => [],
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [OAuthProtocolController, McpController],
      providers: [
        { provide: CLOCK_TOKEN, useValue: clock },
        { provide: TX_MANAGER_TOKEN, useValue: fakeTx },
        { provide: OAUTH_REPOSITORY_TOKEN, useValue: oauthRepo },
        { provide: USER_REPOSITORY_TOKEN, useValue: userRepo },
        { provide: ROLE_REPOSITORY_TOKEN, useValue: roleRepo },
        { provide: TEAM_REPOSITORY_TOKEN, useValue: teamRepo },
        { provide: OAuthService, useValue: oauthService },
        { provide: IDENTITY_FACADE_TOKEN, useValue: identityFacade },
        { provide: ONTOLOGY_FACADE_TOKEN, useValue: ontologyFacade },
        { provide: CATALOG_FACADE_TOKEN, useValue: catalogFacade },
        { provide: MCP_AUDIT_REPOSITORY_TOKEN, useValue: auditRepo },
        McpGuardService,
        McpServerFactory,
      ],
    }).compile();

    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    const fastify = app.getHttpAdapter().getInstance();
    registerTraceIdHook(fastify);
    await app.register(fastifyCookie);
    app.useGlobalFilters(new ProblemDetailsExceptionFilter());
    await app.init();
    await fastify.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it("RFC 8414 · RFC 9728 메타데이터와 401 WWW-Authenticate 헤더를 반환한다", async () => {
    const asMeta = await app.inject({
      method: "GET",
      url: "/.well-known/oauth-authorization-server",
    });
    expect(asMeta.statusCode).toBe(200);
    expect(asMeta.json().code_challenge_methods_supported).toEqual(["S256"]);
    expect(asMeta.json().registration_endpoint).toContain("/oauth/register");

    const prMeta = await app.inject({
      method: "GET",
      url: "/.well-known/oauth-protected-resource",
    });
    expect(prMeta.statusCode).toBe(200);
    expect(prMeta.json().resource).toContain("/mcp");

    const prAlias = await app.inject({
      method: "GET",
      url: "/.well-known/oauth-protected-resource/mcp",
    });
    expect(prAlias.statusCode).toBe(200);

    const unauth = await app.inject({
      method: "POST",
      url: "/mcp",
      payload: { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
    });
    expect(unauth.statusCode).toBe(401);
    expect(String(unauth.headers["www-authenticate"])).toContain("resource_metadata=");
  });

  it("RFC 7591 DCR은 안전하지 않은 redirect_uri를 거부하고 PKCE S256 → /mcp → 회전 → 폐기 전체 흐름을 처리한다", async () => {
    const badHttp = await app.inject({
      method: "POST",
      url: "/oauth/register",
      payload: {
        client_name: "Evil Client",
        redirect_uris: ["http://evil.example.com/callback"],
      },
    });
    expect(badHttp.statusCode).toBe(400);

    const badJs = await app.inject({
      method: "POST",
      url: "/oauth/register",
      payload: {
        client_name: "XSS Client",
        redirect_uris: ["javascript:alert(1)"],
      },
    });
    expect(badJs.statusCode).toBe(400);

    const dcrRes = await app.inject({
      method: "POST",
      url: "/oauth/register",
      payload: {
        client_name: "Test MCP IDE",
        redirect_uris: ["http://127.0.0.1:8765/cb", "cursor://mcp/callback"],
        token_endpoint_auth_method: "none",
      },
    });
    expect(dcrRes.statusCode).toBe(201);
    const client = dcrRes.json() as { client_id: string; scope: string };
    expect(client.client_id.startsWith("cowork_mcp_")).toBe(true);

    const verifier = "v".repeat(64);
    const challenge = computeS256Challenge(verifier);
    const authorized = await oauthService.authorizeDecide(principal, {
      clientId: client.client_id,
      scopes: ["mcp:read", "ontology:read"],
      codeChallenge: challenge,
      codeChallengeMethod: "S256",
      redirectUri: "http://127.0.0.1:8765/cb",
      approve: true,
    });
    expect(authorized.status).toBe("authorized");
    const code = authorized.code!;

    // 잘못된 code_verifier 거부
    const wrongVerifier = await app.inject({
      method: "POST",
      url: "/oauth/token",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: client.client_id,
        code,
        code_verifier: "x".repeat(64),
        redirect_uri: "http://127.0.0.1:8765/cb",
      }).toString(),
    });
    expect(wrongVerifier.statusCode).toBe(400);

    // 올바른 PKCE form 교환
    const tokenRes = await app.inject({
      method: "POST",
      url: "/oauth/token",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: client.client_id,
        code,
        code_verifier: verifier,
        redirect_uri: "http://127.0.0.1:8765/cb",
      }).toString(),
    });
    expect(tokenRes.statusCode).toBe(200);
    expect(tokenRes.headers["cache-control"]).toBe("no-store");
    const tokens = tokenRes.json() as { access_token: string; refresh_token: string };

    // 인가 코드 재사용 거부
    const replayRes = await app.inject({
      method: "POST",
      url: "/oauth/token",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: client.client_id,
        code,
        code_verifier: verifier,
        redirect_uri: "http://127.0.0.1:8765/cb",
      }).toString(),
    });
    expect(replayRes.statusCode).toBe(400);

    // Bearer OAuth 2.1 토큰으로 /mcp initialize & ontology_get
    const mcpCall = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        authorization: `Bearer ${tokens.access_token}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "ontology_get",
          arguments: { entity_key: "product.coop" },
        },
      },
    });
    expect(mcpCall.statusCode).toBe(200);
    expect(mcpCall.json().result.content[0].text).toContain("product.coop");

    // 리프레시 토큰 회전
    const refreshedRes = await app.inject({
      method: "POST",
      url: "/oauth/token",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: client.client_id,
        refresh_token: tokens.refresh_token,
      }).toString(),
    });
    expect(refreshedRes.statusCode).toBe(200);
    const rotated = refreshedRes.json() as { access_token: string };

    // 토큰 폐기 후 /mcp 401
    const revokeRes = await app.inject({
      method: "POST",
      url: "/oauth/revoke",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: new URLSearchParams({ token: rotated.access_token }).toString(),
    });
    expect(revokeRes.statusCode).toBe(200);

    const afterRevoke = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        authorization: `Bearer ${rotated.access_token}`,
        accept: "application/json, text/event-stream",
      },
      payload: { jsonrpc: "2.0", id: 2, method: "initialize", params: {} },
    });
    expect(afterRevoke.statusCode).toBe(401);
  });
});
