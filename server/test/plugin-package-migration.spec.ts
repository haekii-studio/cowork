import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Clock } from "../src/shared/domain/clock";
import { estimateTextTokens } from "../src/shared/domain/token-estimate";
import { BusinessException } from "../src/shared/error/business-exception";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { BuilderTesterService } from "../src/modules/assistant/application/builder-tester/builder-tester.service";
import type { AssistantToolBuilder } from "../src/modules/assistant/application/chat/assistant-tool.builder";
import type { ExternalMcpClientPort } from "../src/modules/assistant/domain/external-mcp-client.port";
import type { AuditFacade } from "../src/modules/audit";
import type { CatalogFacade, CatalogItemSummary, CatalogItemType } from "../src/modules/catalog";
import { CatalogFacadeImpl } from "../src/modules/catalog/application/catalog.facade.impl";
import type { CatalogQuery } from "../src/modules/catalog/application/catalog.query";
import { PluginService } from "../src/modules/catalog/application/plugin/plugin.service";
import { AppInstallation } from "../src/modules/catalog/domain/app/app-installation";
import { AppManifest } from "../src/modules/catalog/domain/app/app-manifest";
import type { AppRepository } from "../src/modules/catalog/domain/app/app.repository";
import { CatalogItem } from "../src/modules/catalog/domain/item/catalog-item";
import type {
  CatalogItemRepository,
  SkillFileInput,
} from "../src/modules/catalog/domain/item/catalog-item.repository";
import { PluginMcpServer } from "../src/modules/catalog/domain/item/plugin-mcp-server";
import type { PluginPackageRepository } from "../src/modules/catalog/domain/item/plugin-package.repository";
import { PluginSkill, type PluginSkillFile } from "../src/modules/catalog/domain/item/plugin-skill";
import type { RemoteMcpInspectorPort } from "../src/modules/catalog/domain/item/remote-mcp-inspector.port";
import { TokenEstimatePolicy } from "../src/modules/catalog/domain/item/token-estimate.policy";
import type { AuthPrincipal, IdentityFacade } from "../src/modules/identity";

describe("ADR-0018 Slice 1: 단일 패키지 플러그인 스키마·도메인·캐시 API", () => {
  const fixedNow = new Date("2026-12-30T01:00:00.000Z");
  const clock: Clock = { now: () => fixedNow };
  const tx: TxManager = {
    inReadTx: (fn) => fn(),
    inWriteTx: (fn) => fn(),
    current: () => ({}) as never,
  };

  const adminPrincipal: AuthPrincipal = {
    userId: "00000000-0000-4000-8000-000000000001",
    email: "admin@example.org",
    displayName: "Admin",
    role: "admin",
    permissions: ["apps.approve", "agents.manage"],
    authType: "session",
    scopes: [],
    allowedProjectIds: null,
  };

  const memberPrincipal: AuthPrincipal = {
    userId: "00000000-0000-4000-8000-000000000002",
    email: "member@example.org",
    displayName: "Member",
    role: "member",
    permissions: ["apps.use", "agents.use"],
    authType: "session",
    scopes: [],
    allowedProjectIds: null,
  };

  const appsApproverPrincipal: AuthPrincipal = {
    ...memberPrincipal,
    userId: "00000000-0000-4000-8000-000000000003",
    permissions: ["apps.approve"],
  };

  const agentsManagerPrincipal: AuthPrincipal = {
    ...memberPrincipal,
    userId: "00000000-0000-4000-8000-000000000004",
    permissions: ["agents.manage"],
  };

  function toSummary(item: CatalogItem): CatalogItemSummary {
    return {
      id: item.id,
      itemType: item.itemType,
      slug: item.slug,
      canonicalKey: item.canonicalKey,
      title: item.title,
      description: item.description,
      visibility: item.visibility,
      origin: item.origin,
      sourceOrigin: item.sourceOrigin,
      sourceRepoId: item.sourceRepoId,
      sourcePath: item.sourcePath,
      audience: item.audience,
      runtime: item.runtime,
      autonomy: item.autonomy,
      tier: item.tier,
      status: item.status,
      version: item.version,
      iconUrl: item.iconUrl,
      homepageUrl: item.homepageUrl,
      screenshots: [...item.screenshots],
      tags: [...item.tags],
      updatedAt: item.updatedAt.toISOString(),
    };
  }

  function createHarness(options?: {
    withPackageRepo?: boolean;
    mcpInspector?: RemoteMcpInspectorPort;
  }) {
    const items = new Map<string, CatalogItem>();
    const manifests = new Map<string, AppManifest>();
    const installs: AppInstallation[] = [];
    const legacySkillFiles = new Map<string, SkillFileInput[]>();
    const bundleEdges: Array<{ bundleItemId: string; memberItemId: string }> = [];
    const pkgSkills = new Map<string, PluginSkill>();
    const pkgSkillFiles = new Map<string, PluginSkillFile[]>();
    const pkgMcpServers = new Map<string, PluginMcpServer>();
    const auditActions: string[] = [];

    const itemRepo: CatalogItemRepository = {
      findByCanonicalKey: async (key) =>
        [...items.values()].find((i) => i.canonicalKey === key && !i.deletedAt) ?? null,
      findById: async (id) => {
        const item = items.get(id);
        return item && !item.deletedAt ? item : null;
      },
      findIdMapByCanonicalKeys: async () => new Map(),
      listAllActive: async () => [...items.values()].filter((i) => !i.deletedAt),
      listActiveBySlug: async (slug) =>
        [...items.values()].filter((i) => i.slug === slug.trim().toLowerCase() && !i.deletedAt),
      listBySourceRepoId: async () => [],
      save: async (item) => {
        items.set(item.id, item);
      },
      replaceSkillFiles: async (itemId, files) => {
        legacySkillFiles.set(itemId, [...files]);
      },
      upsertSkillFile: async () => undefined,
      deleteSkillFile: async () => false,
      replaceEntityRefs: async () => undefined,
      replaceBundleMembers: async () => undefined,
    };

    const appRepo: AppRepository = {
      findAppBySlug: async (slug) => {
        const item = [...items.values()].find(
          (i) => i.itemType === "app" && i.slug === slug.trim().toLowerCase() && !i.deletedAt,
        );
        if (!item) return null;
        const manifest = manifests.get(item.id);
        return manifest ? { item, manifest } : null;
      },
      listAllApps: async () =>
        [...items.values()]
          .filter((i) => i.itemType === "app" && !i.deletedAt && manifests.has(i.id))
          .map((item) => ({ item, manifest: manifests.get(item.id)! })),
      listAppsBySourceRepoId: async () => [],
      saveManifest: async (m) => {
        manifests.set(m.catalogItemId, m);
      },
      listInstallationsForUser: async () => [...installs],
      listOrgInstallations: async () => installs.filter((i) => i.scope === "org"),
      findInstallation: async ({ catalogItemId, scope, userId }) =>
        installs.find(
          (i) =>
            i.catalogItemId === catalogItemId &&
            i.scope === scope &&
            (scope === "org" || i.userId === userId),
        ) ?? null,
      saveInstallation: async (inst) => {
        installs.push(inst);
      },
      deleteInstallation: async () => false,
      listFavoritesForUser: async () => [],
      addFavorite: async () => undefined,
      removeFavorite: async () => false,
      reorderFavorites: async () => undefined,
      listSidebarPrefsForUser: async () => [],
      upsertSidebarPrefs: async () => undefined,
      deleteSidebarPref: async () => false,
      deleteAllSidebarPrefs: async () => undefined,
    };

    const packageRepo: PluginPackageRepository = {
      listSkillsByPluginItemId: async (pluginItemId) =>
        [...pkgSkills.values()]
          .filter((s) => s.pluginItemId === pluginItemId)
          .sort((a, b) => a.sortOrder - b.sortOrder || a.slug.localeCompare(b.slug)),
      listSkillsByPluginItemIds: async (pluginItemIds) => {
        const map = new Map<string, PluginSkill[]>();
        for (const id of pluginItemIds) {
          const list = [...pkgSkills.values()]
            .filter((s) => s.pluginItemId === id)
            .sort((a, b) => a.sortOrder - b.sortOrder || a.slug.localeCompare(b.slug));
          if (list.length > 0) map.set(id, list);
        }
        return map;
      },
      findSkill: async (pluginItemId, slug) =>
        [...pkgSkills.values()].find(
          (s) => s.pluginItemId === pluginItemId && s.slug === slug.trim().toLowerCase(),
        ) ?? null,
      findSkillBySlug: async (slug) =>
        [...pkgSkills.values()].find((s) => s.slug === slug.trim().toLowerCase()) ?? null,
      saveSkill: async (skill) => {
        pkgSkills.set(`${skill.pluginItemId}:${skill.slug}`, skill);
      },
      deleteSkill: async (pluginItemId, slug) =>
        pkgSkills.delete(`${pluginItemId}:${slug.trim().toLowerCase()}`),

      listSkillFiles: async (pluginSkillId) =>
        [...(pkgSkillFiles.get(pluginSkillId) ?? [])].sort((a, b) =>
          a.relPath.localeCompare(b.relPath),
        ),
      countSkillFilesBySkillIds: async (skillIds) => {
        const map = new Map<string, number>();
        for (const id of skillIds) {
          const count = pkgSkillFiles.get(id)?.length ?? 0;
          if (count > 0) map.set(id, count);
        }
        return map;
      },
      findSkillFile: async (pluginSkillId, relPath) =>
        (pkgSkillFiles.get(pluginSkillId) ?? []).find((f) => f.relPath === relPath) ?? null,
      replaceSkillFiles: async (pluginSkillId, files, now) => {
        pkgSkillFiles.set(
          pluginSkillId,
          files.map((f, idx) => ({
            id: `file-${pluginSkillId}-${idx}`,
            pluginSkillId,
            relPath: f.relPath,
            content: f.content,
            contentHash: f.contentHash,
            blobSha256: f.blobSha256,
            mimeType: f.mimeType,
            sizeBytes: f.sizeBytes,
            isBinary: f.isBinary,
            executable: f.executable,
            lineCount: f.lineCount,
            updatedAt: now,
          })),
        );
      },
      upsertSkillFile: async (pluginSkillId, file, now) => {
        const list = [...(pkgSkillFiles.get(pluginSkillId) ?? [])];
        const next: PluginSkillFile = {
          id: `file-${pluginSkillId}-${file.relPath}`,
          pluginSkillId,
          relPath: file.relPath,
          content: file.content,
          contentHash: file.contentHash,
          blobSha256: file.blobSha256,
          mimeType: file.mimeType,
          sizeBytes: file.sizeBytes,
          isBinary: file.isBinary,
          executable: file.executable,
          lineCount: file.lineCount,
          updatedAt: now,
        };
        const idx = list.findIndex((f) => f.relPath === file.relPath);
        if (idx >= 0) list[idx] = next;
        else list.push(next);
        pkgSkillFiles.set(pluginSkillId, list);
      },
      deleteSkillFile: async (pluginSkillId, relPath) => {
        const list = pkgSkillFiles.get(pluginSkillId) ?? [];
        const next = list.filter((f) => f.relPath !== relPath);
        pkgSkillFiles.set(pluginSkillId, next);
        return next.length !== list.length;
      },

      listMcpServersByPluginItemId: async (pluginItemId) =>
        [...pkgMcpServers.values()]
          .filter((s) => s.pluginItemId === pluginItemId)
          .sort((a, b) => a.serverKey.localeCompare(b.serverKey)),
      listMcpServersByPluginItemIds: async (pluginItemIds) => {
        const map = new Map<string, PluginMcpServer[]>();
        for (const id of pluginItemIds) {
          const list = [...pkgMcpServers.values()]
            .filter((s) => s.pluginItemId === id)
            .sort((a, b) => a.serverKey.localeCompare(b.serverKey));
          if (list.length > 0) map.set(id, list);
        }
        return map;
      },
      findMcpServer: async (pluginItemId, serverKey) =>
        pkgMcpServers.get(`${pluginItemId}:${serverKey.trim().toLowerCase()}`) ?? null,
      saveMcpServer: async (server) => {
        pkgMcpServers.set(`${server.pluginItemId}:${server.serverKey}`, server);
      },
      deleteMcpServer: async (pluginItemId, serverKey) =>
        pkgMcpServers.delete(`${pluginItemId}:${serverKey.trim().toLowerCase()}`),
    };

    const catalogQuery = {
      findDetailByCanonicalKey: async (canonicalKey: string) => {
        const item = [...items.values()].find((i) => i.canonicalKey === canonicalKey && !i.deletedAt);
        if (!item) return null;
        const files = legacySkillFiles.get(item.id) ?? [];
        const members =
          item.itemType === "bundle"
            ? bundleEdges
                .filter((e) => e.bundleItemId === item.id)
                .map((e) => items.get(e.memberItemId))
                .filter((m): m is CatalogItem => Boolean(m && !m.deletedAt))
                .sort((a, b) => a.canonicalKey.localeCompare(b.canonicalKey))
                .map(toSummary)
            : [];
        return {
          ...toSummary(item),
          feedSourceId: null,
          activation: {},
          spec: { ...item.spec },
          contentBody: item.contentBody,
          refs: [],
          files: files.map((f) => ({
            relPath: f.relPath,
            contentHash: f.contentHash,
            blobSha256: f.blobSha256,
            mimeType: f.mimeType,
            sizeBytes: f.sizeBytes,
            isBinary: f.isBinary,
            executable: f.executable,
            lineCount: f.lineCount,
            downloadUrl: `/api/v1/catalog/skills/${item.slug}/file/raw?path=${encodeURIComponent(f.relPath)}`,
            updatedAt: fixedNow.toISOString(),
          })),
          bundleMembers: members,
          createdAt: fixedNow.toISOString(),
        };
      },
      findSkillFile: async (slug: string, relPath: string, opts?: { itemType?: CatalogItemType }) => {
        const item = [...items.values()].find(
          (i) => !i.deletedAt && i.slug === slug && (!opts?.itemType || i.itemType === opts.itemType),
        );
        if (!item) return null;
        const file = (legacySkillFiles.get(item.id) ?? []).find((f) => f.relPath === relPath);
        if (!file) return null;
        return {
          relPath: file.relPath,
          content: file.content,
          contentHash: file.contentHash,
          blobSha256: file.blobSha256,
          mimeType: file.mimeType,
          sizeBytes: file.sizeBytes,
          isBinary: file.isBinary,
          executable: file.executable,
          lineCount: file.lineCount,
          downloadUrl: `/api/v1/catalog/skills/${item.slug}/file/raw?path=${encodeURIComponent(file.relPath)}`,
          updatedAt: fixedNow.toISOString(),
        };
      },
      listItemIdsWithSkillFiles: async () =>
        [...legacySkillFiles.entries()].filter(([, list]) => list.length > 0).map(([id]) => id),
      listActiveBundleMemberships: async () =>
        bundleEdges.filter((edge) => {
          const bundle = items.get(edge.bundleItemId);
          const member = items.get(edge.memberItemId);
          return Boolean(bundle && !bundle.deletedAt && member && !member.deletedAt);
        }),
    } as unknown as CatalogQuery;

    const identityFacade = {
      listUserRoleIds: async () => [],
      findUsersByIds: async () => new Map(),
      provisionOAuthClient: async () => {
        throw new Error("unused");
      },
      syncOAuthClient: async () => undefined,
    } as unknown as IdentityFacade;

    const auditFacade = {
      record: async (entry: { action: string }) => {
        auditActions.push(entry.action);
      },
    } as unknown as AuditFacade;

    const pluginService = new PluginService(
      tx,
      clock,
      itemRepo,
      appRepo,
      catalogQuery,
      identityFacade,
      auditFacade,
      undefined,
      undefined,
      options?.withPackageRepo === false ? undefined : packageRepo,
      options?.mcpInspector,
    );

    const facade = new CatalogFacadeImpl({} as never, {} as never, pluginService);

    const seedItem = (params: {
      id: string;
      itemType: CatalogItemType;
      slug: string;
      title: string;
      description?: string;
      runtime?: CatalogItem["runtime"];
      contentBody?: string | null;
      spec?: Record<string, unknown>;
      mcpUrl?: string | null;
      installed?: boolean;
    }) => {
      const item = CatalogItem.create({
        id: params.id,
        itemType: params.itemType,
        slug: params.slug,
        title: params.title,
        description: params.description ?? `${params.title} 설명`,
        visibility: "public",
        origin: "local",
        feedSourceId: null,
        sourceOrigin: "org",
        audience: "dev",
        runtime: params.runtime,
        autonomy: null,
        tier: null,
        status: "verified",
        version: "1.0.0",
        iconUrl: null,
        homepageUrl: null,
        screenshots: [],
        activation: {},
        tags: [],
        spec: params.spec ?? {},
        contentBody: params.contentBody ?? null,
        actorId: adminPrincipal.userId,
        now: fixedNow,
      });
      items.set(item.id, item);

      if (params.itemType === "app") {
        manifests.set(
          item.id,
          AppManifest.create({
            catalogItemId: item.id,
            launchUrl: `https://${params.slug}.example.org/`,
            mcpUrl: params.mcpUrl ?? null,
            authMode: "none",
            capabilities: params.mcpUrl ? ["ui", "mcp"] : ["ui"],
            approvalStatus: "approved",
            now: fixedNow,
          }),
        );
      }

      if (params.installed) {
        installs.push(
          AppInstallation.create({
            id: `inst-${params.id}`,
            catalogItemId: item.id,
            scope: "org",
            userId: null,
            pinned: false,
            now: fixedNow,
          }),
        );
      }
      return item;
    };

    return {
      pluginService,
      facade,
      packageRepo,
      seedItem,
      auditActions,
      legacySkillFiles,
      bundleEdges,
    };
  }

  it("TokenEstimatePolicy는 CJK(1.5자/토큰)와 ASCII(4자/토큰)를 분리 계산한다", () => {
    expect(TokenEstimatePolicy.estimateText("")).toBe(0);
    expect(TokenEstimatePolicy.estimateText("   ")).toBe(0);
    expect(TokenEstimatePolicy.estimateText("abcd")).toBe(1);
    expect(TokenEstimatePolicy.estimateText("abcdefghij")).toBe(3); // ceil(10 / 4)
    expect(TokenEstimatePolicy.estimateText("가나다")).toBe(2); // ceil(3 / 1.5)
    expect(TokenEstimatePolicy.estimateText("가나다abcd")).toBe(3); // ceil(3/1.5 + 4/4)
    expect(estimateTextTokens("가나다abcd")).toBe(3);

    const descTokens = TokenEstimatePolicy.estimateSkillDescription({
      slug: "backend-guide",
      title: "백엔드 규칙",
      description: "API 설계 기준",
    });
    expect(descTokens).toBeGreaterThan(5);
    expect(TokenEstimatePolicy.estimateSkillDescription({ slug: "", title: "", description: "  " })).toBe(0);

    const toolTokens = TokenEstimatePolicy.estimateMcpTool({
      name: "search_docs",
      description: "문서를 검색합니다",
      inputJsonSchema: { type: "object", properties: { q: { type: "string" } } },
    });
    expect(toolTokens).toBeGreaterThan(10);
    expect(TokenEstimatePolicy.estimateMcpToolsTotal([{ tokenEstimate: 12 }, { tokenEstimate: 8 }])).toBe(20);
  });

  it("PluginSkill 및 PluginMcpServer 도메인 불변식과 엔드포인트 변경 시 캐시 무효화를 보장한다", () => {
    const skill = PluginSkill.create({
      id: "ps-1",
      pluginItemId: "item-1",
      slug: "api-rules",
      title: "API 규칙",
      description: "REST API 설계 기준",
      deliveryHint: "agents_routed",
      contentBody: "# API 규칙\r\n본문",
      now: fixedNow,
    });
    expect(skill.contentBody).toBe("# API 규칙\n본문");
    expect(skill.deliveryHint).toBe("agents_routed");
    expect(skill.descriptionTokenEstimate).toBeGreaterThan(0);
    expect(skill.bodyTokenEstimate).toBeGreaterThan(0);

    const prevHash = skill.contentHash;
    skill.update({ contentBody: "# API 규칙\n수정됨" }, new Date("2026-12-30T02:00:00.000Z"));
    expect(skill.contentHash).not.toBe(prevHash);

    expect(() =>
      PluginSkill.create({
        id: "ps-bad",
        pluginItemId: "item-1",
        slug: "Invalid_Slug",
        title: "잘못됨",
        now: fixedNow,
      }),
    ).toThrow();

    const server = PluginMcpServer.create({
      id: "mcp-1",
      pluginItemId: "item-1",
      title: "원격 MCP",
      mcpUrl: "https://mcp.example.org/v1",
      now: fixedNow,
    });
    expect(server.serverKey).toBe("default");
    expect(server.toolsSyncedAt).toBeNull();

    server.applyToolsCache(
      {
        toolCount: 2,
        toolsTokenEstimate: 150,
        tools: [
          { name: "list", description: "목록 조회", tokenEstimate: 80 },
          { name: "get", description: "단건 조회", tokenEstimate: 70 },
        ],
        syncedAt: fixedNow,
      },
      fixedNow,
    );
    expect(server.cachedToolCount).toBe(2);
    expect(server.cachedToolsTokenEstimate).toBe(150);
    expect(server.toolsSyncedAt).toEqual(fixedNow);

    // URL 변경 시 기존 캐시 동기화 시각이 무효화되어야 한다.
    server.updateConfig({ mcpUrl: "https://mcp.example.org/v2" }, new Date("2026-12-30T03:00:00.000Z"));
    expect(server.toolsSyncedAt).toBeNull();
  });

  it("0027 SQL 마이그레이션은 3개 정규화 테이블·인덱스·멱등 백필·stdio 제외·guide 라우팅 힌트를 포함한다", () => {
    const drizzleDir = path.resolve(__dirname, "../drizzle");
    const files = fs.readdirSync(drizzleDir).filter((f) => f.endsWith(".sql"));
    for (let i = 1; i <= 25; i++) {
      const prefix = String(i).padStart(4, "0") + "_";
      expect(files.some((f) => f.startsWith(prefix))).toBe(true);
    }

    const sqlText = fs.readFileSync(
      path.join(drizzleDir, "0027_plugin_packages_and_context_budget.sql"),
      "utf8",
    );
    expect(sqlText).toContain("CREATE TABLE IF NOT EXISTS plugin_skills");
    expect(sqlText).toContain("CREATE TABLE IF NOT EXISTS plugin_skill_files");
    expect(sqlText).toContain("CREATE TABLE IF NOT EXISTS plugin_mcp_servers");
    expect(sqlText).toContain("CREATE UNIQUE INDEX IF NOT EXISTS uq_plugin_skills_item_slug");
    expect(sqlText).toContain("CREATE UNIQUE INDEX IF NOT EXISTS uq_plugin_skill_files_skill_path");
    expect(sqlText).toContain("CREATE UNIQUE INDEX IF NOT EXISTS uq_plugin_mcp_servers_item_key");
    expect(sqlText).toContain("ON CONFLICT (plugin_item_id, slug) DO NOTHING");
    expect(sqlText).toContain("ON CONFLICT (plugin_skill_id, rel_path) DO NOTHING");
    expect(sqlText).toContain("ON CONFLICT (plugin_item_id, server_key) DO NOTHING");
    expect(sqlText).toContain("'agents_routed'");
    expect(sqlText).toContain("deleted_at IS NULL");
    expect(sqlText).toContain("IN ('http', 'sse')");

    const sql0029 = fs.readFileSync(
      path.join(drizzleDir, "0029_skill_requires_capabilities.sql"),
      "utf8",
    );
    expect(sql0029).toContain("ADD COLUMN IF NOT EXISTS requires_json jsonb NOT NULL DEFAULT '[]'::jsonb");
    expect(sql0029).toContain("WHERE requires_json = '[]'::jsonb");
    expect(sql0029).toContain("'[\"git\", \"bin:gh\"]'::jsonb");
    expect(sql0029).toContain("'[\"mcp:cloudflare\"]'::jsonb");
    expect(sql0029).toContain("'[\"filesystem\", \"shell\", \"git\"]'::jsonb");
    expect(sql0029).toContain("'[\"filesystem\", \"shell\"]'::jsonb");
  });

  it("멀티 스킬 패키지 조회·개별 스킬/하위 파일 열람·연결 가능/선로드 토큰 플래그가 정확히 계산된다", async () => {
    const h = createHarness();
    const pkg = h.seedItem({
      id: "bundle-dev",
      itemType: "bundle",
      slug: "dev-pack",
      title: "개발 패키지",
      installed: true,
    });
    const skillGuide = PluginSkill.create({
      id: "ps-guide",
      pluginItemId: pkg.id,
      slug: "server-rules",
      title: "서버 규칙",
      description: "백엔드 구현 규칙",
      deliveryHint: "agents_routed",
      contentBody: "# 서버 규칙",
      sortOrder: 0,
      now: fixedNow,
    });
    const skillReview = PluginSkill.create({
      id: "ps-review",
      pluginItemId: pkg.id,
      slug: "code-review",
      title: "코드 리뷰",
      description: "PR 리뷰 체크리스트",
      deliveryHint: "skill",
      contentBody: "# 코드 리뷰",
      sortOrder: 1,
      now: fixedNow,
    });
    await h.packageRepo.saveSkill(skillGuide);
    await h.packageRepo.saveSkill(skillReview);
    await h.packageRepo.upsertSkillFile(
      skillReview.id,
      {
        relPath: "references/checklist.md",
        content: "- 경계 검사",
        contentHash: "hash-check",
        blobSha256: null,
        mimeType: "text/markdown; charset=utf-8",
        sizeBytes: 15,
        isBinary: false,
        executable: false,
        lineCount: 1,
      },
      fixedNow,
    );

    const screenOnlyApp = h.seedItem({
      id: "app-screen",
      itemType: "app",
      slug: "screen-only",
      title: "화면 전용 앱",
      installed: true,
    });

    const workspaceOnlySkill = h.seedItem({
      id: "skill-ws",
      itemType: "skill",
      slug: "ws-only",
      title: "워크스페이스 전용 스킬",
      runtime: "workspace",
      contentBody: "# 로컬 전용",
      installed: true,
    });
    await h.packageRepo.saveSkill(
      PluginSkill.create({
        id: "ps-ws",
        pluginItemId: workspaceOnlySkill.id,
        slug: "ws-only",
        title: "워크스페이스 전용 스킬",
        description: "로컬 파일 편집용",
        runtime: "workspace",
        contentBody: "# 로컬 전용",
        now: fixedNow,
      }),
    );

    const list = await h.pluginService.listPlugins(adminPrincipal, {
      tab: "browse",
      category: "all",
      capability: "all",
      source: "all",
    });
    const devSummary = list.items.find((i) => i.slug === "dev-pack")!;
    expect(devSummary.skillCount).toBe(2);
    expect(devSummary.agentConnectable).toBe(true);
    expect(devSummary.preloadTokenEstimate).toBe(
      skillGuide.descriptionTokenEstimate + skillReview.descriptionTokenEstimate,
    );
    expect(devSummary.skills.map((s) => `${s.slug}:${s.deliveryHint}`)).toEqual([
      "server-rules:agents_routed",
      "code-review:skill",
    ]);
    expect(devSummary.skills.find((s) => s.slug === "code-review")?.fileCount).toBe(1);

    const screenSummary = list.items.find((i) => i.id === screenOnlyApp.id)!;
    expect(screenSummary.agentConnectable).toBe(false);
    expect(screenSummary.preloadTokenEstimate).toBe(0);
    expect(screenSummary.skillCount).toBe(0);

    const wsSummary = list.items.find((i) => i.slug === "ws-only")!;
    // ADR-0020: runtime='workspace'라도 스킬이 존재하면 연결 가능(agentConnectable=true),
    // 코어 에이전트 역량 미충족으로 기본 선로드 토큰 추정치는 0이다.
    expect(wsSummary.agentConnectable).toBe(true);
    expect(wsSummary.preloadTokenEstimate).toBe(0);
    expect(wsSummary.skillCount).toBe(1);
    expect(wsSummary.skills[0]?.requires).toEqual(["filesystem", "shell"]);

    const resolved = await h.facade.resolvePluginBySlug("dev-pack", "bundle");
    expect(resolved?.agentConnectable).toBe(true);
    expect(resolved?.skills).toHaveLength(2);

    const nestedDetail = await h.facade.getPluginSkillDetail("dev-pack", "code-review", adminPrincipal);
    expect(nestedDetail?.pluginCanonicalKey).toBe("bundle.dev-pack");
    expect(nestedDetail?.files.map((f) => f.relPath)).toEqual(["references/checklist.md"]);

    const nestedDoc = await h.facade.getPluginSkillFile(
      "dev-pack",
      "code-review",
      "SKILL.md",
      adminPrincipal,
    );
    expect(nestedDoc?.content).toBe("# 코드 리뷰");

    const nestedRef = await h.facade.getPluginSkillFile(
      "dev-pack",
      "code-review",
      "references/checklist.md",
      adminPrincipal,
    );
    expect(nestedRef?.content).toBe("- 경계 검사");
  });

  it("전환 기간에는 plugin_skills 미적재 시 기존 bundleMembers·contentBody·mcpUrl 폴백으로 조회된다", async () => {
    const h = createHarness({ withPackageRepo: false });
    const bundle = h.seedItem({
      id: "b-legacy",
      itemType: "bundle",
      slug: "legacy-pack",
      title: "레거시 번들",
    });
    const guide = h.seedItem({
      id: "g-legacy",
      itemType: "guide",
      slug: "legacy-guide",
      title: "레거시 가이드",
      runtime: "universal",
      contentBody: "# 레거시 가이드 본문",
    });
    h.bundleEdges.push({ bundleItemId: bundle.id, memberItemId: guide.id });
    h.legacySkillFiles.set(guide.id, [
      {
        relPath: "references/old.md",
        content: "old ref",
        contentHash: "old-hash",
        blobSha256: null,
        mimeType: "text/markdown; charset=utf-8",
        sizeBytes: 7,
        isBinary: false,
        executable: false,
        lineCount: 1,
      },
    ]);

    const mcpApp = h.seedItem({
      id: "app-mcp-legacy",
      itemType: "app",
      slug: "legacy-mcp-app",
      title: "레거시 MCP 앱",
      mcpUrl: "https://legacy-mcp.example.org/mcp",
    });

    const bundleDetail = await h.pluginService.getPluginDetail(adminPrincipal, "legacy-pack", "bundle");
    expect(bundleDetail.skillCount).toBe(1);
    expect(bundleDetail.agentConnectable).toBe(true);
    expect(bundleDetail.skills[0]).toMatchObject({
      slug: "legacy-guide",
      deliveryHint: "agents_routed",
      fileCount: 1,
    });

    const fallbackSkill = await h.facade.getPluginSkillDetail(
      "legacy-pack",
      "legacy-guide",
      adminPrincipal,
    );
    expect(fallbackSkill?.contentBody).toBe("# 레거시 가이드 본문");
    const fallbackFile = await h.facade.getPluginSkillFile(
      "legacy-pack",
      "legacy-guide",
      "references/old.md",
      adminPrincipal,
    );
    expect(fallbackFile?.content).toBe("old ref");

    const appDetail = await h.pluginService.getPluginDetail(adminPrincipal, mcpApp.slug, "app");
    expect(appDetail.agentConnectable).toBe(true);
    expect(appDetail.mcpServers).toHaveLength(1);
    expect(appDetail.mcpServers[0]?.mcpUrl).toBe("https://legacy-mcp.example.org/mcp");
  });

  it("refreshMcpTools 권한 제어·캐시 갱신·원격 실패 시 기존 캐시 보존이 동작한다", async () => {
    let shouldFail = false;
    const inspector: RemoteMcpInspectorPort = {
      listTools: vi.fn(async () => {
        if (shouldFail) {
          throw new Error("원격 MCP 연결 실패");
        }
        return {
          tools: [
            {
              name: "search_issues",
              description: "이슈 목록을 검색합니다.",
              inputJsonSchema: { type: "object", properties: { q: { type: "string" } } },
            },
            {
              name: "get_issue",
              description: "이슈 단건을 조회합니다.",
              inputJsonSchema: { type: "object", properties: { id: { type: "string" } } },
            },
          ],
        };
      }),
    };

    const h = createHarness({ mcpInspector: inspector });
    const mcpItem = h.seedItem({
      id: "mcp-item-1",
      itemType: "mcp",
      slug: "issue-tracker",
      title: "이슈 트래커",
      spec: { transport: "http", url: "https://issues.example.org/mcp" },
      installed: true,
    });
    const server = PluginMcpServer.create({
      id: "ms-1",
      pluginItemId: mcpItem.id,
      serverKey: "default",
      title: "이슈 트래커",
      transport: "http",
      mcpUrl: "https://issues.example.org/mcp",
      now: fixedNow,
    });
    await h.packageRepo.saveMcpServer(server);

    await expect(
      h.pluginService.refreshMcpTools(memberPrincipal, "issue-tracker", {}),
    ).rejects.toBeInstanceOf(BusinessException);

    const refreshedByApprover = await h.pluginService.refreshMcpTools(
      appsApproverPrincipal,
      "issue-tracker",
      {},
    );
    expect(refreshedByApprover.totalToolCount).toBe(2);
    expect(refreshedByApprover.totalToolsTokenEstimate).toBeGreaterThan(0);
    expect(refreshedByApprover.warnings).toEqual([]);
    expect(refreshedByApprover.mcpServers[0]?.toolsSyncedAt).toBe(fixedNow.toISOString());
    expect(h.auditActions).toContain("plugin.mcp_tools_refreshed");

    // agents.manage 권한도 허용되며, 원격 실패 시 기존 캐시 수치는 보존된다.
    shouldFail = true;
    const failedRefresh = await h.pluginService.refreshMcpTools(
      agentsManagerPrincipal,
      "issue-tracker",
      {},
    );
    expect(failedRefresh.warnings).toHaveLength(1);
    expect(failedRefresh.warnings[0]?.reason).toContain("원격 MCP 연결 실패");
    expect(failedRefresh.totalToolCount).toBe(2);
    expect(failedRefresh.totalToolsTokenEstimate).toBe(refreshedByApprover.totalToolsTokenEstimate);
  });

  it("BuilderTesterService.listTools 성공 시 updatePluginMcpToolsCache를 호출하고 캐시 오류를 격리한다", async () => {
    const updateCacheSpy = vi.fn(async () => null);
    const closeSpy = vi.fn(async () => undefined);
    const catalog = {
      resolvePluginBySlug: vi.fn(async () => ({
        id: "plugin-mcp-1",
        slug: "demo-mcp",
        itemType: "mcp" as const,
        canonicalKey: "mcp.demo-mcp",
        title: "데모 MCP",
        mcpUrl: "https://demo-mcp.example.org/mcp",
        mcpTransport: "http" as const,
        installed: true,
      })),
      updatePluginMcpToolsCache: updateCacheSpy,
    } as unknown as CatalogFacade;

    const mcpClient: ExternalMcpClientPort = {
      connect: vi.fn(async () => ({
        tools: [
          {
            name: "demo_mcp_list_items",
            rawName: "list_items",
            isWrite: false,
            description: "항목 목록 조회",
            source: "mcp" as const,
            inputJsonSchema: { type: "object", properties: { q: { type: "string" } } },
            execute: async () => ({ items: [] }),
          },
        ],
        warnings: [],
        close: closeSpy,
      })),
    };

    const tester = new BuilderTesterService(
      catalog,
      mcpClient,
      {} as AssistantToolBuilder,
      { record: vi.fn(async () => undefined) } as unknown as AuditFacade,
      clock,
    );

    const view = await tester.listTools(adminPrincipal, "demo-mcp", "mcp");
    expect(view.connected).toBe(true);
    expect(updateCacheSpy).toHaveBeenCalledTimes(1);
    expect(updateCacheSpy).toHaveBeenCalledWith(
      "plugin-mcp-1",
      "default",
      expect.objectContaining({
        toolCount: 1,
        syncedAt: fixedNow,
        tools: [expect.objectContaining({ name: "list_items", description: "항목 목록 조회" })],
      }),
    );

    updateCacheSpy.mockRejectedValueOnce(new Error("db busy"));
    const resilient = await tester.listTools(adminPrincipal, "demo-mcp", "mcp");
    expect(resilient.connected).toBe(true);
    expect(resilient.tools).toHaveLength(1);
    expect(closeSpy).toHaveBeenCalledTimes(2);
  });
});
