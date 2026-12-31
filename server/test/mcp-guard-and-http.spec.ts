import "reflect-metadata";
import fastifyCookie from "@fastify/cookie";
import { Test } from "@nestjs/testing";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { FixedClock, CLOCK_TOKEN } from "../src/shared/domain/clock";
import { BusinessException } from "../src/shared/error/business-exception";
import { PG_POOL_TOKEN, TX_MANAGER_TOKEN } from "../src/shared/persistence/database.tokens";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { HealthController } from "../src/shared/web/health.controller";
import { ProblemDetailsExceptionFilter } from "../src/shared/web/problem-details.filter";
import { registerTraceIdHook } from "../src/shared/web/trace-id.context";
import {
  CATALOG_FACADE_TOKEN,
  type CatalogFacade,
} from "../src/modules/catalog";
import {
  IDENTITY_FACADE_TOKEN,
  type AuthPrincipal,
  type IdentityFacade,
} from "../src/modules/identity";
import { IdentityErrorCode } from "../src/modules/identity/application/identity.error-code";
import {
  MCP_AUDIT_REPOSITORY_TOKEN,
  type McpAuditRecord,
  type McpAuditRepository,
} from "../src/modules/mcp/application/mcp-audit.repository";
import { McpController } from "../src/modules/mcp/application/mcp.controller";
import { McpGuardService } from "../src/modules/mcp/application/mcp-guard.service";
import { McpServerFactory } from "../src/modules/mcp/application/mcp-server.factory";
import {
  ONTOLOGY_FACADE_TOKEN,
  type OntologyFacade,
} from "../src/modules/ontology";

const TEST_PAT = "cowork_pat_test_token_1234567890abcdef";
<<<<<<< HEAD
=======
const TEST_PAT_WRITE = "cowork_pat_write_token_1234567890abcdef";
>>>>>>> swarm-backend-agents-a5790c36-cowork

describe("Fastify 5 HTTP 규약 및 Remote MCP 2중 격리 가드 통합 테스트", () => {
  let app: NestFastifyApplication;
  let dbHealthy = true;
  const auditLogs: McpAuditRecord[] = [];
  const createEntitySpy = vi.fn();
  const proposeChangeSpy = vi.fn();
  const supersedeEntitySpy = vi.fn();
  const getReviewCandidatesSpy = vi.fn();

  beforeAll(async () => {
    const testPrincipal: AuthPrincipal = {
      userId: "00000000-0000-4000-8000-000000000100",
      email: "dev@example.com",
      displayName: "Test Dev",
      role: "owner",
      authType: "pat",
      patId: "00000000-0000-4000-8000-000000000101",
      scopes: ["mcp:read", "ontology:read", "ontology:propose", "catalog:read", "projects:write"],
      allowedProjectIds: null,
    };

    const writePrincipal: AuthPrincipal = {
      ...testPrincipal,
      patId: "00000000-0000-4000-8000-000000000102",
      scopes: [
        "mcp:read",
        "ontology:read",
        "ontology:propose",
        "ontology:write",
        "catalog:read",
        "projects:write",
      ],
      permissions: ["knowledge.write"],
    };

    const identityFacade: IdentityFacade = {
      authenticatePat: async (raw) =>
        raw === TEST_PAT ? testPrincipal : raw === TEST_PAT_WRITE ? writePrincipal : null,
      authenticateBearerToken: async (raw) =>
        raw === TEST_PAT ? testPrincipal : raw === TEST_PAT_WRITE ? writePrincipal : null,
      authenticateSessionToken: async () => null,
      consumeWsTicket: async () => null,
      verifyOAuthAccessToken: async () => null,
      provisionOAuthClient: async (params) => ({
        clientId: `cowork_app_${params.appSlug}`,
        clientSecret: "cowork_sec_test",
        appSlug: params.appSlug,
        allowedOrigins: [...params.allowedOrigins],
        allowedScopes: [...params.allowedScopes],
      }),
      syncOAuthClient: async () => undefined,
      listUserRoleIds: async () => [],
      listUserRoleSlugs: async () => [],
      listRoleMemberUserIds: async () => [],
      listTeamMemberUserIds: async () => [],
      listUserTeamIds: async () => [],
      listAllTeams: async () => [],
      listUserGroupIds: async () => [],
      listUserGroupSlugs: async () => [],
      listGroupMemberUserIds: async () => [],
      checkAiQuota: async (_userId, billingSource) => ({
        monthKey: "2026-12",
        billingSource,
        usedOrgTokens: 0,
        usedPersonalTokens: 0,
        monthlyTokenLimit: null,
        enforceHardBlock: false,
        usagePercent: 0,
        status: "ok",
        shouldBlock: false,
        crossedWarningThreshold: null,
      }),
      consumeAiQuotaAlert: async () => null,
      listAdminUserIds: async () => [],
      findUserNotificationPrefsByIds: async () => new Map(),
      resolveAuthorizedProject: async ({ projectSlug, guardMode }) => {
        if (projectSlug !== "den") {
          throw new BusinessException(IdentityErrorCode.PROJECT_NOT_ALLOWED);
        }
        return {
          project: {
            id: "00000000-0000-4000-8000-000000000200",
            slug: "den",
            name: "Den",
            repoSlug: "example-org/den",
            ontologyProductKey: "product.den",
            visibility: "private",
            isActive: true,
          },
          guardMode: guardMode ?? "project_query",
        };
      },
      ensureProjectForOnboarding: async ({ slug, name, repoSlug, visibility }) => ({
        created: slug !== "den",
        project: {
          id: "00000000-0000-4000-8000-000000000201",
          slug,
          name,
          repoSlug: repoSlug ?? null,
          ontologyProductKey: null,
          visibility: visibility ?? "private",
          isActive: true,
        },
        mcpJson: {
          mcpServers: {
            cowork: {
              type: "http",
              url: `http://localhost:3000/mcp?project=${slug}`,
            },
          },
        },
        markerJson: {
          schemaVersion: 1,
          project: slug,
        },
      }),
      findUsersByIds: async () => new Map(),
      listActiveUsers: async () => [],
      findActiveUserById: async () => null,
      listProjectsForPrincipal: async () => [],
    };

    const ontologyFacade: OntologyFacade = {
      getEntityByKey: async (key) =>
        key === "product.den"
          ? {
              id: "00000000-0000-4000-8000-000000000300",
              entityKey: "product.den",
              namespace: "product",
              domainGroup: "products",
              title: "Den",
              summary: "셀프호스트 AI 회사 본부",
              status: "verified",
              pinned: true,
              validFrom: null,
              validTo: null,
              attributes: { name: "Den", repo: "example-org/den", visibility: "public" },
              currentRevisionNo: 1,
              sourceChannel: "web",
              createdBy: null,
              updatedBy: null,
              outgoingRelations: [],
              incomingRelations: [],
              createdAt: "2026-12-17T00:00:00.000Z",
              updatedAt: "2026-12-17T00:00:00.000Z",
            }
          : null,
      getEntitiesByKeys: async () => new Map(),
      getEntityAttributesByKey: async () => null,
      searchEntities: async () => ({ items: [], nextCursor: null }),
      analyzeImpact: async (key) => ({
        rootEntityKey: key,
        rootTitle: "Den",
        directEntities: [],
        transitiveEntities: [],
        impactedAssets: [],
      }),
      getProjectContext: async () => ({
        product: null,
        policies: [
          {
            id: "00000000-0000-4000-8000-000000000301",
            entityKey: "policy.no-secrets",
            namespace: "policy",
            domainGroup: "policies",
            title: "실물 시크릿 금지",
            summary: "금고에만 보관",
            status: "verified",
            pinned: true,
            validFrom: null,
            validTo: null,
            currentRevisionNo: 1,
            sourceChannel: "web",
            createdBy: null,
            updatedBy: null,
            updatedAt: "2026-12-17T00:00:00.000Z",
          },
        ],
        relatedDomains: [],
        relatedSecrets: [],
      }),
      getPinnedSummary: async () => ({
        asOf: "2026-12-29T00:00:00.000Z",
        markdown:
          "[TBox] 유형 2개 · 관계 1개 · 제약 1개\n- 기본 유형: products, policies\n## 핵심 지식베이스 목차 (1건 · 기준 2026-12-29)\n- `policy.no-secrets` [정책] 실물 시크릿 금지",
        items: [
          {
            entityKey: "policy.no-secrets",
            title: "실물 시크릿 금지",
            domainGroup: "policies",
            namespace: "policy",
            status: "verified",
            validFrom: null,
            validTo: null,
            keyRelations: [],
          },
        ],
        totalPinnedCount: 1,
        truncated: false,
      }),
      getReviewCandidates: async (params) => {
        getReviewCandidatesSpy(params);
        return {
          asOf: "2026-12-29T00:00:00.000Z",
          expiringWithinDays: params?.expiringWithinDays ?? 14,
          constraintViolations: [
            {
              kind: "orphan_secret",
              severity: "warning",
              entityKeys: ["secret.orphan"],
              title: "고아 시크릿",
              summary: "어느 항목도 참조하지 않는 시크릿입니다.",
            },
          ],
          duplicates: [],
          conflicts: [],
          expiringSoon: [],
          totalCount: 1,
        };
      },
      getSchema: async () => ({
        entityTypes: [],
        relationTypes: [],
        constraints: [],
      }),
      createEntityType: async () => {
        throw new Error("not used in test");
      },
      updateEntityType: async () => {
        throw new Error("not used in test");
      },
      deleteEntityType: async () => undefined,
      createRelationType: async () => {
        throw new Error("not used in test");
      },
      deleteRelationType: async () => undefined,
      createConstraint: async () => {
        throw new Error("not used in test");
      },
      updateConstraint: async () => {
        throw new Error("not used in test");
      },
      listProposals: async () => [],
      createProposal: async () => {
        throw new Error("not used in test");
      },
      approveProposal: async () => {
        throw new Error("not used in test");
      },
      rejectProposal: async () => {
        throw new Error("not used in test");
      },
      createEntity: async (input) => {
        createEntitySpy(input);
        return {
          id: "00000000-0000-4000-8000-000000000399",
          entityKey: input.entityKey,
          namespace: input.entityKey.split(".")[0] as "product",
          domainGroup: input.domainGroup,
          title: input.title ?? input.entityKey,
          summary: input.summary ?? "",
          status: input.directApply ? (input.status ?? "verified") : "needs-review",
          pinned: Boolean(input.pinned),
          validFrom: input.validFrom ?? null,
          validTo: input.validTo ?? null,
          currentRevisionNo: 1,
          sourceChannel: input.sourceChannel ?? "web",
          createdBy: null,
          updatedBy: null,
          attributes: input.attributes,
          outgoingRelations: [],
          incomingRelations: [],
          createdAt: "2026-12-29T00:00:00.000Z",
          updatedAt: "2026-12-29T00:00:00.000Z",
        };
      },
      proposeChange: async (input) => {
        proposeChangeSpy(input);
        if (input.directApply) {
          return {
            entityKey: input.entityKey,
            revisionNo: 2,
            status: "verified",
          };
        }
        return {
          entityKey: input.entityKey,
          revisionNo: 1,
          status: "verified",
          proposalId: "00000000-0000-4000-8000-000000000777",
          proposalStatus: "pending",
        };
      },
      supersedeEntity: async (input) => {
        supersedeEntitySpy(input);
        return {
          supersededEntityKey: input.oldEntityKey,
          supersededValidTo: "2026-12-28T23:59:59.999Z",
          createdEntity: {
            id: "00000000-0000-4000-8000-000000000400",
            entityKey: input.newEntityKey,
            namespace: input.newEntityKey.split(".")[0] as "product",
            domainGroup: input.domainGroup ?? "products",
            title: input.title ?? input.newEntityKey,
            summary: input.summary ?? "",
            status: "verified",
            pinned: Boolean(input.pinned),
            validFrom: input.effectiveFrom ?? "2026-12-29T00:00:00.000Z",
            validTo: input.validTo ?? null,
            currentRevisionNo: 1,
            sourceChannel: input.sourceChannel ?? "web",
            createdBy: null,
            updatedBy: null,
            attributes: input.attributes,
            outgoingRelations: [],
            incomingRelations: [],
            createdAt: "2026-12-29T00:00:00.000Z",
            updatedAt: "2026-12-29T00:00:00.000Z",
          },
        };
      },
    };

    const catalogFacade: CatalogFacade = {
      resolvePluginBySlug: async () => null,
      searchCatalog: async () => ({ items: [], nextCursor: null }),
      getSkillDetail: async () => null,
      getSkillFile: async () => null,
      getPluginSkillDetail: async () => null,
      getPluginSkillFile: async () => null,
      updatePluginMcpToolsCache: async () => null,
      getMcpByKey: async () => null,
      listApprovedMcps: async () => [],
      listBundles: async () => [],
      recommendContext: async () => ({ recommendations: [] }),
      pullContext: async ({ projectSlug }) => ({
        projectSlug,
        items: [],
        agentsManagedBlock: "",
        lockFilePath: ".agents/context.lock.json",
        lockEntries: {},
      }),
      checkDrift: async () => ({
        checkedAt: "2026-12-18T00:00:00.000Z",
        summary: { up_to_date: 0, outdated: 0, drifted: 0, frozen: 0 },
        items: [],
      }),
      freezeContext: async ({ canonicalKey }) => ({
        canonicalKey,
        mode: "frozen",
        frozenReason: null,
        driftStatus: "frozen",
      }),
      proposeUpstream: async ({ canonicalKey, baseVersion, summary }) => ({
        id: "prop-1",
        canonicalKey,
        baseVersion,
        summary,
        status: "pending",
        createdAt: "2026-12-18T00:00:00.000Z",
      }),
    };

    const auditRepo: McpAuditRepository = {
      record: async (entry) => {
        auditLogs.push(entry);
      },
      listRecent: async () => [],
    };

    const fakeTx = {
      inWriteTx: async <T>(fn: () => Promise<T>) => fn(),
      inReadTx: async <T>(fn: () => Promise<T>) => fn(),
      current: () => ({}) as never,
    } satisfies TxManager;

    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController, McpController],
      providers: [
        { provide: CLOCK_TOKEN, useValue: new FixedClock(new Date("2026-12-17T00:00:00Z")) },
        {
          provide: PG_POOL_TOKEN,
          useValue: {
            query: async () => {
              if (!dbHealthy) throw new Error("DB down");
              return { rows: [{ "?column?": 1 }] };
            },
          },
        },
        { provide: TX_MANAGER_TOKEN, useValue: fakeTx },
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
    await app?.close();
  });

  it("GET /api/v1/health는 { status: UP }과 X-Trace-Id 헤더를 반환하고 DB 장애 시 503을 반환한다", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "UP" });
    expect(res.headers["x-trace-id"]).toBeTruthy();

    dbHealthy = false;
    try {
      const failRes = await app.inject({ method: "GET", url: "/api/v1/health" });
      expect(failRes.statusCode).toBe(503);
    } finally {
      dbHealthy = true;
    }
  });

  it("PAT 없이 /mcp를 호출하면 RFC 9457 Problem Details 401을 반환한다", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/mcp?project=den",
      payload: { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
    });
    expect(res.statusCode).toBe(401);
    expect(String(res.headers["content-type"])).toContain("application/problem+json");
    const body = res.json();
    expect(body.code).toBe("COMMON_UNAUTHORIZED");
    expect(body.traceId).toBeTruthy();
  });

  it("1차 방어: 화이트리스트에 없는 프로젝트 슬러그는 403으로 차단한다", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/mcp?project=unknown-personal-repo",
      headers: {
        authorization: `Bearer ${TEST_PAT}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "test-client", version: "1.0.0" },
        },
      },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("IDENTITY_PROJECT_NOT_ALLOWED");
  });

  it("1차 방어: 등록 프로젝트(?project=den)는 initialize와 ontology_get 도구를 정상 실행한다", async () => {
    const initRes = await app.inject({
      method: "POST",
      url: "/mcp?project=den",
      headers: {
        authorization: `Bearer ${TEST_PAT}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "test-client", version: "1.0.0" },
        },
      },
    });
    expect(initRes.statusCode).toBe(200);
    const initJson = initRes.json();
    expect(initJson.result.instructions).toContain("[TBox]");
    expect(initJson.result.instructions).toContain("policy.no-secrets");

    const callRes = await app.inject({
      method: "POST",
      url: "/mcp?project=den",
      headers: {
        authorization: `Bearer ${TEST_PAT}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "ontology_get",
          arguments: { entity_key: "product.den" },
        },
      },
    });
    expect(callRes.statusCode).toBe(200);
    const callJson = callRes.json();
    expect(callJson.result.isError).toBeFalsy();
    expect(callJson.result.content[0].text).toContain("product.den");
  });

  it("2차 방어: 전역 /mcp 연결은 프로젝트 동기화 도구에 마커를 강제하고, 회사 온톨로지 조회는 PAT만으로 허용한다", async () => {
    const orgOpenRes = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        authorization: `Bearer ${TEST_PAT}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 30,
        method: "tools/call",
        params: {
          name: "ontology_get",
          arguments: { entity_key: "product.den" },
        },
      },
    });
    expect(orgOpenRes.statusCode).toBe(200);
    const orgOpenJson = orgOpenRes.json();
    expect(orgOpenJson.result.isError).toBeFalsy();
    expect(orgOpenJson.result.content[0].text).toContain("product.den");
    expect(auditLogs.some((log) => log.guardMode === "pat_org_open")).toBe(true);

    const deniedRes = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        authorization: `Bearer ${TEST_PAT}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "cowork_project_context",
          arguments: {},
        },
      },
    });
    expect(deniedRes.statusCode).toBe(200);
    const deniedJson = deniedRes.json();
    expect(deniedJson.result.isError).toBe(true);
    expect(deniedJson.result.content[0].text).toContain("COWORK_PROJECT_GUARD_REQUIRED");

    const allowedRes = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        authorization: `Bearer ${TEST_PAT}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "cowork_project_context",
          arguments: {
            project_context: { project: "den" },
          },
        },
      },
    });
    expect(allowedRes.statusCode).toBe(200);
    const allowedJson = allowedRes.json();
    expect(allowedJson.result.isError).toBeFalsy();
    expect(allowedJson.result.content[0].text).toContain("product.den");
    expect(auditLogs.some((log) => log.guardMode === "marker_verified")).toBe(true);
  });

  it("전역 /mcp 연결에서 cowork_init_project 호출 시 신규 프로젝트 등록·스니펫·추천을 반환하고 MCP 프롬프트를 노출한다", async () => {
    const initRes = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        authorization: `Bearer ${TEST_PAT}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "cowork_init_project",
          arguments: {
            slug: "new-app",
            name: "New App",
            repo_slug: "example-org/new-app",
            stacks: ["nestjs", "react"],
          },
        },
      },
    });
    expect(initRes.statusCode).toBe(200);
    const initJson = initRes.json();
    expect(initJson.result.isError).toBeFalsy();
    const payload = JSON.parse(initJson.result.content[0].text) as {
      created: boolean;
      project: { slug: string };
      projectContext: { project: string; markerToken?: string };
      markerJson: { schemaVersion: number; project: string };
      mcpJson: { mcpServers: { cowork: { url: string } } };
      symlinkGuide: {
        canonicalSourceDir: string;
        agentSkillDirs: string[];
        gitignoreEntries: string[];
      };
      nextSteps: string[];
    };
    expect(payload.created).toBe(true);
    expect(payload.project.slug).toBe("new-app");
    expect(payload.projectContext.project).toBe("new-app");
    expect(payload.projectContext.markerToken).toBeUndefined();
    expect(payload.markerJson).toEqual({ schemaVersion: 1, project: "new-app" });
    expect(payload.mcpJson.mcpServers.cowork.url).toContain("?project=new-app");
    expect((payload.mcpJson.mcpServers.cowork as { headers?: unknown }).headers).toBeUndefined();
    expect(payload.symlinkGuide.canonicalSourceDir).toBe(".agents/skills");
    expect(payload.symlinkGuide.agentSkillDirs).toEqual([
      ".claude/skills",
      ".cursor/skills",
      ".codex/skills",
      ".grok/skills",
    ]);
    expect(payload.symlinkGuide.gitignoreEntries).toContain(".grok/skills/");
    expect(payload.nextSteps.join(" ")).toContain(".agents/skills/");
    expect(payload.nextSteps.join(" ")).toContain("agents_routed");

    const promptsRes = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        authorization: `Bearer ${TEST_PAT}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 6,
        method: "prompts/list",
        params: {},
      },
    });
    expect(promptsRes.statusCode).toBe(200);
    const promptsJson = promptsRes.json();
    const promptNames = (promptsJson.result.prompts as Array<{ name: string }>).map((p) => p.name);
    expect(promptNames).toContain("cowork_onboard");
    expect(promptNames).toContain("cowork_doctor");
  });

  it("ontology_create·ontology_propose_change·ontology_supersede는 기본 needs-review이고 ontology:write 없는 즉시 반영을 차단한다", async () => {
    const createDraftRes = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        authorization: `Bearer ${TEST_PAT}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 20,
        method: "tools/call",
        params: {
          name: "ontology_create",
          arguments: {
            entity_key: "product.sample-app",
            domain_group: "products",
            attributes: { name: "Sample App", repo: "example/sample", visibility: "private" },
            reason: "신규 저장소 스캔 초안",
          },
        },
      },
    });
    expect(createDraftRes.statusCode).toBe(200);
    const createDraftJson = createDraftRes.json();
    expect(createDraftJson.result.isError).toBeFalsy();
    expect(JSON.parse(createDraftJson.result.content[0].text).status).toBe("needs-review");
    expect(createEntitySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        entityKey: "product.sample-app",
        sourceChannel: "mcp",
      }),
    );

    const createDirectDenied = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        authorization: `Bearer ${TEST_PAT}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 21,
        method: "tools/call",
        params: {
          name: "ontology_create",
          arguments: {
            entity_key: "product.sample-direct",
            domain_group: "products",
            attributes: { name: "Sample", repo: "example/sample", visibility: "private" },
            direct_apply: true,
            reason: "즉시 반영 시도",
          },
        },
      },
    });
    expect(createDirectDenied.statusCode).toBe(200);
    expect(createDirectDenied.json().result.isError).toBe(true);
    expect(createDirectDenied.json().result.content[0].text).toContain("ontology:write");

    const proposeDraftRes = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        authorization: `Bearer ${TEST_PAT}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 22,
        method: "tools/call",
        params: {
          name: "ontology_propose_change",
          arguments: {
            entity_key: "product.den",
            attributes_patch: { site: "https://example.org" },
            title: "Den Updated",
            summary: "요약 갱신",
            pinned: true,
            valid_from: "2026-12-29",
            valid_to: null,
            reason: "메타데이터 변경 제안",
          },
        },
      },
    });
    expect(proposeDraftRes.statusCode).toBe(200);
    const proposeDraftJson = proposeDraftRes.json();
    expect(proposeDraftJson.result.isError).toBeFalsy();
    const proposeDraftPayload = JSON.parse(proposeDraftJson.result.content[0].text) as {
      status: string;
      proposalId: string;
      proposalStatus: string;
    };
    expect(proposeDraftPayload.status).toBe("verified");
    expect(proposeDraftPayload.proposalId).toBe("00000000-0000-4000-8000-000000000777");
    expect(proposeDraftPayload.proposalStatus).toBe("pending");
    expect(proposeChangeSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        entityKey: "product.den",
        directApply: false,
        sourceChannel: "mcp",
      }),
    );

    const proposeDirectDenied = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        authorization: `Bearer ${TEST_PAT}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 23,
        method: "tools/call",
        params: {
          name: "ontology_propose_change",
          arguments: {
            entity_key: "product.den",
            attributes_patch: { site: "https://example.org" },
            direct_apply: true,
            reason: "권한 없는 즉시 수정",
          },
        },
      },
    });
    expect(proposeDirectDenied.statusCode).toBe(200);
    expect(proposeDirectDenied.json().result.isError).toBe(true);
    expect(proposeDirectDenied.json().result.content[0].text).toContain("ontology:write");
    expect(proposeDirectDenied.json().result.content[0].text).toContain("kb_proposals");

    const supersedeDenied = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        authorization: `Bearer ${TEST_PAT}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 24,
        method: "tools/call",
        params: {
          name: "ontology_supersede",
          arguments: {
            old_entity_key: "product.den",
            new_entity_key: "product.cowork",
            attributes: { name: "Cowork", repo: "example/cowork", visibility: "public" },
            reason: "권한 없는 교체 시도",
          },
        },
      },
    });
    expect(supersedeDenied.statusCode).toBe(200);
    expect(supersedeDenied.json().result.isError).toBe(true);
    expect(supersedeDenied.json().result.content[0].text).toContain("ontology:write");

    const supersedeOk = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        authorization: `Bearer ${TEST_PAT_WRITE}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 25,
        method: "tools/call",
        params: {
          name: "ontology_supersede",
          arguments: {
            old_entity_key: "product.den",
            new_entity_key: "product.cowork",
            domain_group: "services",
            attributes: { name: "Cowork", repo: "example/cowork", visibility: "public" },
            reason: "권한자 교체 반영",
          },
        },
      },
    });
    expect(supersedeOk.statusCode).toBe(200);
    expect(supersedeOk.json().result.isError).toBeFalsy();
    expect(supersedeEntitySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        oldEntityKey: "product.den",
        newEntityKey: "product.cowork",
        domainGroup: "services",
        sourceChannel: "mcp",
      }),
    );

    const schemaRes = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        authorization: `Bearer ${TEST_PAT}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 26,
        method: "tools/call",
        params: { name: "ontology_schema", arguments: {} },
      },
    });
    expect(schemaRes.statusCode).toBe(200);
    expect(schemaRes.json().result.isError).toBeFalsy();
    expect(JSON.parse(schemaRes.json().result.content[0].text)).toEqual({
      entityTypes: [],
      relationTypes: [],
      constraints: [],
    });

    const checkRes = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        authorization: `Bearer ${TEST_PAT}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 27,
        method: "tools/call",
        params: { name: "ontology_check", arguments: { expiring_within_days: 7 } },
      },
    });
    expect(checkRes.statusCode).toBe(200);
    expect(checkRes.json().result.isError).toBeFalsy();
    expect(
      (JSON.parse(checkRes.json().result.content[0].text) as { constraintViolations: unknown[] })
        .constraintViolations,
    ).toHaveLength(1);
    const checkDefaultRes = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        authorization: `Bearer ${TEST_PAT}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 28,
        method: "tools/call",
        params: { name: "ontology_check", arguments: {} },
      },
    });
    expect(checkDefaultRes.statusCode).toBe(200);
    expect(checkDefaultRes.json().result.isError).toBeFalsy();
    expect(getReviewCandidatesSpy).toHaveBeenCalledWith(
      expect.objectContaining({ expiringWithinDays: undefined }),
    );
  });
});
