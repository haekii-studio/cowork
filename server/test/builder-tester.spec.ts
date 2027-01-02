import { describe, expect, it, vi } from "vitest";
import type { Clock } from "../src/shared/domain/clock";
import { BusinessException } from "../src/shared/error/business-exception";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { BuilderTesterService } from "../src/modules/assistant/application/builder-tester/builder-tester.service";
import { AssistantToolBuilder } from "../src/modules/assistant/application/chat/assistant-tool.builder";
import type { AssistantRepository } from "../src/modules/assistant/domain/assistant.repository";
import type {
  ExternalMcpClientPort,
  RemoteMcpSession,
  RemoteMcpTarget,
} from "../src/modules/assistant/domain/external-mcp-client.port";
import { McpToolSafetyPolicy } from "../src/modules/assistant/domain/mcp-tool-safety.policy";
import type { AuditFacade, RecordAuditLogInput } from "../src/modules/audit";
import type { BrandingFacade } from "../src/modules/branding";
import type { CatalogFacade, ResolvedPluginInfo } from "../src/modules/catalog";
import type { FeedFacade } from "../src/modules/feed";
import type { AuthPrincipal, IdentityFacade } from "../src/modules/identity";
import type { OntologyFacade } from "../src/modules/ontology";

describe("Phase 3 빌더 연결 테스터 API (BuilderTesterService)", () => {
  const fixedNow = new Date("2026-12-28T07:30:00.000Z");
  const clock: Clock = { now: () => fixedNow };
  const tx: TxManager = {
    inReadTx: (fn) => fn(),
    inWriteTx: (fn) => fn(),
    current: () => ({}) as never,
  };

  const memberPrincipal: AuthPrincipal = {
    userId: "00000000-0000-4000-8000-000000000010",
    email: "member@example.org",
    displayName: "일반 구성원",
    role: "member",
    permissions: ["apps.use", "agents.use"],
    authType: "session",
    scopes: [],
    allowedProjectIds: null,
  };

  const adminPrincipal: AuthPrincipal = {
    ...memberPrincipal,
    userId: "00000000-0000-4000-8000-000000000011",
    email: "admin@example.org",
    displayName: "관리자",
    role: "admin",
    permissions: ["apps.use", "agents.use"],
  };

  const appsApproverPrincipal: AuthPrincipal = {
    ...memberPrincipal,
    userId: "00000000-0000-4000-8000-000000000012",
    permissions: ["apps.approve"],
  };

  const agentsManagerPrincipal: AuthPrincipal = {
    ...memberPrincipal,
    userId: "00000000-0000-4000-8000-000000000013",
    permissions: ["agents.manage"],
  };

  function createHarness(options?: {
    plugins?: Record<string, ResolvedPluginInfo>;
    mcpConnect?: (targets: ReadonlyArray<RemoteMcpTarget>) => Promise<RemoteMcpSession>;
  }) {
    const auditRecords: RecordAuditLogInput[] = [];
    const connectSpy = vi.fn(
      options?.mcpConnect ??
        (async () => ({
          tools: [],
          warnings: [],
          close: vi.fn(async () => undefined),
        })),
    );

    const catalog = {
      resolvePluginBySlug: vi.fn(async (slug: string) => options?.plugins?.[slug] ?? null),
      searchCatalog: vi.fn(async () => ({ items: [], nextCursor: null, hasMore: false })),
      getSkillDetail: vi.fn(async () => null),
      getSkillFile: vi.fn(async () => null),
    } as unknown as CatalogFacade;

    const mcpClient: ExternalMcpClientPort = {
      connect: connectSpy,
    };

    const ontology = {
      searchEntities: vi.fn(async (params: { q?: string }) => ({
        items: [
          {
            entityKey: "product.demo",
            title: "데모 제품",
            summary: `검색어: ${params.q ?? ""}`,
            status: "verified",
            domainGroup: "product",
          },
        ],
        nextCursor: null,
        hasMore: false,
      })),
      getEntityByKey: vi.fn(async () => null),
      analyzeImpact: vi.fn(async () => ({ nodes: [], edges: [] })),
    } as unknown as OntologyFacade;

    const feed = {} as FeedFacade;
    const repo = {
      listAccessibleProfiles: vi.fn(async () => []),
      searchPersonalMemories: vi.fn(async () => []),
      saveMemory: vi.fn(async () => undefined),
    } as unknown as AssistantRepository;
    const branding = {
      getPublicBranding: vi.fn(async () => ({
        name: "Fellow",
        tagline: "테스트",
        serverVersion: "0.3.8",
      })),
    } as unknown as BrandingFacade;
    const identity = {
      listActiveUsers: vi.fn(async () => []),
    } as unknown as IdentityFacade;

    const toolBuilder = new AssistantToolBuilder(
      ontology,
      catalog,
      feed,
      repo,
      tx,
      clock,
      branding,
      identity,
    );

    const audit: AuditFacade = {
      record: vi.fn(async (input: RecordAuditLogInput) => {
        auditRecords.push(input);
      }),
    };

    const service = new BuilderTesterService(catalog, mcpClient, toolBuilder, audit, clock);
    return { service, auditRecords, connectSpy, ontology };
  }

  it("_fellow(및 하위 호환 _cowork)는 읽기 전용 코어 도구만 노출하고 memory_save는 제외하며 실행 및 감사 기록을 남긴다", async () => {
    const h = createHarness();
    const list = await h.service.listTools(memberPrincipal, "_fellow");

    expect(list.pluginSlug).toBe("_fellow");
    expect(list.canonicalKey).toBe("core.fellow");
    expect(list.itemType).toBe("core");
    expect(list.transport).toBe("core");
    expect(list.endpointUrl).toBe("/mcp");
    expect(list.connected).toBe(true);
    expect(list.canExecuteWrite).toBe(false);
    expect(list.warnings).toEqual([]);

    const names = list.tools.map((t) => t.name);
    expect(names).toContain("workspace_overview");
    expect(names).toContain("ontology_search");
    expect(names).not.toContain("memory_save");
    expect(names).not.toContain("ontology_propose_change");
    expect(names).not.toContain("feed_publish_post");

    // 설명에 '등록된'이 포함된 읽기 도구도 쓰기 도구로 오판하지 않아야 한다.
    const overview = list.tools.find((t) => t.name === "workspace_overview")!;
    expect(overview.isWrite).toBe(false);
    expect(overview.rawName).toBe("workspace_overview");

    const ontologySearch = list.tools.find((t) => t.name === "ontology_search")!;
    expect(ontologySearch.sampleArgs).toEqual({
      q: "",
      namespace: "",
      domainGroup: "",
      status: "verified",
      pinned: false,
      asOf: "",
      includeExpired: false,
      includeScheduled: false,
      validity: "active",
      size: 1,
    });

    const result = await h.service.testTool(memberPrincipal, "_fellow", {
      toolName: "ontology_search",
      args: { q: "demo" },
    });
    expect(result.ok).toBe(true);
    expect(result.statusCode).toBe(200);
    expect(result.statusText).toBe("OK");
    expect(result.pluginSlug).toBe("_fellow");
    expect(result.toolName).toBe("ontology_search");

    const legacyList = await h.service.listTools(memberPrincipal, "_cowork");
    expect(legacyList.pluginSlug).toBe("_fellow");
    expect(legacyList.canonicalKey).toBe("core.fellow");
    expect(result.isWrite).toBe(false);
    expect(result.executedAt).toBe(fixedNow.toISOString());
    expect(result.output).toEqual([
      {
        entityKey: "product.demo",
        title: "데모 제품",
        summary: "검색어: demo",
        status: "verified",
        domainGroup: "product",
      },
    ]);

    expect(h.auditRecords).toHaveLength(1);
    expect(h.auditRecords[0]).toMatchObject({
      actorUserId: memberPrincipal.userId,
      appSlug: "_fellow",
      action: "builder.tool_tested",
      targetType: "plugin",
      targetId: "core",
      metadata: {
        toolName: "ontology_search",
        isWrite: false,
        ok: true,
      },
    });

    await expect(
      h.service.testTool(memberPrincipal, "_fellow", {
        toolName: "memory_save",
        args: { content: "should fail" },
      }),
    ).rejects.toMatchObject({
      errorCode: { httpStatus: 404 },
    });
  });

  it("원격 MCP 도구 목록 탐색·실행 시 auto_allow 탐색, 헤더·transport 전달, session.close() 정리를 보장한다", async () => {
    const closeSpy = vi.fn(async () => undefined);
    const executeSpy = vi.fn(async (args: Record<string, unknown>) => ({
      items: [{ id: "1", query: args.q }],
      apiKey: "should-be-hidden",
    }));

    const h = createHarness({
      plugins: {
        "acme-mcp": {
          id: "mcp-1",
          slug: "acme-mcp",
          itemType: "mcp",
          canonicalKey: "mcp.acme-mcp",
          title: "Acme MCP",
          mcpUrl: "https://mcp.example.org/sse",
          mcpTransport: "sse",
          mcpHeaders: { "X-Workspace": "demo" },
          installed: true,
        },
      },
      mcpConnect: async () => ({
        tools: [
          {
            name: "acme_mcp_search_items",
            rawName: "search_items",
            isWrite: false,
            description: "항목을 검색합니다.",
            source: "mcp",
            inputJsonSchema: {
              type: "object",
              properties: {
                q: { type: "string" },
                limit: { type: "number", minimum: 5 },
                dryRun: { type: "boolean" },
                apiToken: { type: "string" },
              },
            },
            execute: executeSpy,
          },
          {
            name: "acme_mcp_delete_item",
            rawName: "delete_item",
            isWrite: true,
            description: "항목을 삭제합니다.",
            source: "mcp",
            inputJsonSchema: { type: "object", properties: { id: { type: "string" } } },
            execute: vi.fn(async () => ({ deleted: true })),
          },
        ],
        warnings: [],
        close: closeSpy,
      }),
    });

    const list = await h.service.listTools(adminPrincipal, "acme-mcp", "mcp");
    expect(h.connectSpy).toHaveBeenCalledWith([
      {
        canonicalKey: "mcp.acme-mcp",
        title: "Acme MCP",
        transport: "sse",
        url: "https://mcp.example.org/sse",
        headers: { "X-Workspace": "demo" },
        permissionMode: "auto_allow",
      },
    ]);
    expect(list.connected).toBe(true);
    expect(list.transport).toBe("sse");
    expect(list.endpointUrl).toBe("https://mcp.example.org/sse");
    expect(list.canExecuteWrite).toBe(true);
    expect(list.tools).toHaveLength(2);
    expect(list.tools[0]).toMatchObject({
      name: "acme_mcp_search_items",
      rawName: "search_items",
      isWrite: false,
      sampleArgs: {
        q: "",
        limit: 5,
        dryRun: false,
        apiToken: "",
      },
    });
    expect(closeSpy).toHaveBeenCalledTimes(1);

    // rawName으로도 매칭 실행할 수 있어야 한다.
    const testRes = await h.service.testTool(memberPrincipal, "acme-mcp", {
      itemType: "mcp",
      toolName: "search_items",
      args: { q: "hello" },
    });
    expect(testRes.ok).toBe(true);
    expect(testRes.toolName).toBe("acme_mcp_search_items");
    expect(testRes.output).toEqual({
      items: [{ id: "1", query: "hello" }],
      apiKey: "[REDACTED]",
    });
    expect(executeSpy).toHaveBeenCalledWith({ q: "hello" });
    expect(closeSpy).toHaveBeenCalledTimes(2);
  });

  it("MCP가 없는 플러그인(skill)은 transport='none'과 한국어 경고를 반환한다", async () => {
    const h = createHarness({
      plugins: {
        "code-review": {
          id: "skill-1",
          slug: "code-review",
          itemType: "skill",
          canonicalKey: "skill.code-review",
          title: "코드 리뷰 스킬",
          mcpUrl: null,
          mcpTransport: null,
          installed: true,
        },
      },
    });

    const list = await h.service.listTools(memberPrincipal, "code-review", "skill");
    expect(list.transport).toBe("none");
    expect(list.endpointUrl).toBeNull();
    expect(list.connected).toBe(false);
    expect(list.tools).toEqual([]);
    expect(list.warnings[0]).toMatch(/원격 MCP/);
    expect(h.connectSpy).not.toHaveBeenCalled();

    await expect(
      h.service.testTool(memberPrincipal, "code-review", { toolName: "anything" }),
    ).rejects.toBeInstanceOf(BusinessException);
  });

  it("일반 구성원은 쓰기 도구 테스트에서 403을 받고, admin·apps.approve·agents.manage는 실행할 수 있다", async () => {
    const closeSpy = vi.fn(async () => undefined);
    const writeExec = vi.fn(async () => ({ created: true }));

    const h = createHarness({
      plugins: {
        "issue-mcp": {
          id: "mcp-issue",
          slug: "issue-mcp",
          itemType: "mcp",
          canonicalKey: "mcp.issue-mcp",
          title: "이슈 MCP",
          mcpUrl: "https://issue.example.org/mcp",
          mcpTransport: "http",
          installed: true,
        },
      },
      mcpConnect: async () => ({
        tools: [
          {
            name: "issue_mcp_create_issue",
            rawName: "create_issue",
            isWrite: true,
            description: "새 이슈를 생성합니다.",
            source: "mcp",
            inputJsonSchema: { type: "object", properties: {} },
            execute: writeExec,
          },
        ],
        warnings: [],
        close: closeSpy,
      }),
    });

    await expect(
      h.service.testTool(memberPrincipal, "issue-mcp", { toolName: "create_issue" }),
    ).rejects.toMatchObject({
      errorCode: { httpStatus: 403 },
    });
    expect(writeExec).not.toHaveBeenCalled();
    expect(closeSpy).toHaveBeenCalledTimes(1);

    for (const allowed of [adminPrincipal, appsApproverPrincipal, agentsManagerPrincipal]) {
      const res = await h.service.testTool(allowed, "issue-mcp", {
        toolName: "create_issue",
      });
      expect(res.ok).toBe(true);
      expect(res.isWrite).toBe(true);
    }
    expect(writeExec).toHaveBeenCalledTimes(3);
  });

  it("시크릿 재귀 마스킹과 원격 실행 오류(502) 응답·감사 기록이 정확히 동작한다", async () => {
    const circular: Record<string, unknown> = { ok: true };
    circular.self = circular;

    expect(
      McpToolSafetyPolicy.redactSecrets({
        accessToken: "abc",
        nested: {
          api_key: "k1",
          password: "p1",
          authorization: "Bearer z",
          cookie: "sid=1",
          clientSecret: "s1",
          safe: "visible",
          list: [{ token: "t1", label: "keep" }],
          circular,
        },
      }),
    ).toEqual({
      accessToken: "[REDACTED]",
      nested: {
        api_key: "[REDACTED]",
        password: "[REDACTED]",
        authorization: "[REDACTED]",
        cookie: "[REDACTED]",
        clientSecret: "[REDACTED]",
        safe: "visible",
        list: [{ token: "[REDACTED]", label: "keep" }],
        circular: { ok: true, self: "[CIRCULAR]" },
      },
    });

    const h = createHarness({
      plugins: {
        "flaky-mcp": {
          id: "mcp-flaky",
          slug: "flaky-mcp",
          itemType: "mcp",
          canonicalKey: "mcp.flaky-mcp",
          title: "Flaky MCP",
          mcpUrl: "https://flaky.example.org/mcp",
          mcpTransport: "http",
          installed: true,
        },
      },
      mcpConnect: async () => ({
        tools: [
          {
            name: "flaky_get_status",
            rawName: "get_status",
            isWrite: false,
            description: "상태 조회",
            source: "mcp",
            inputJsonSchema: { type: "object", properties: {} },
            execute: async () => {
              throw new Error("원격 서버 응답 오류");
            },
          },
        ],
        warnings: [],
        close: async () => undefined,
      }),
    });

    const failRes = await h.service.testTool(memberPrincipal, "flaky-mcp", {
      toolName: "get_status",
    });
    expect(failRes.ok).toBe(false);
    expect(failRes.statusCode).toBe(502);
    expect(failRes.statusText).toBe("Bad Gateway");
    expect(failRes.output).toBeNull();
    expect(failRes.error).toBe("원격 서버 응답 오류");
    expect(h.auditRecords).toHaveLength(1);
    expect(h.auditRecords[0]?.metadata).toMatchObject({
      toolName: "flaky_get_status",
      isWrite: false,
      ok: false,
    });
  });
});
