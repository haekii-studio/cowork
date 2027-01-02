import { describe, expect, it, vi } from "vitest";
import type { Clock } from "../src/shared/domain/clock";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { PluginAgentContributorImpl } from "../src/modules/assistant/application/plugin-binding/plugin-agent.contributor";
import { PluginBindingService } from "../src/modules/assistant/application/plugin-binding/plugin-binding.service";
import type {
  AssistantRepository,
  StoredAssistantEquipment,
} from "../src/modules/assistant/domain/assistant.repository";
import { AssistantProfile } from "../src/modules/assistant/domain/profile/assistant-profile";
import { AiSdkMcpClient } from "../src/modules/assistant/infrastructure/ai-sdk-mcp.client";
import type { AuditFacade } from "../src/modules/audit";
import { CatalogFacadeImpl } from "../src/modules/catalog/application/catalog.facade.impl";
import type { CatalogQuery } from "../src/modules/catalog/application/catalog.query";
import { PluginService } from "../src/modules/catalog/application/plugin/plugin.service";
import type { CatalogFacade, CatalogItemDetail, CatalogSkillFileDetail } from "../src/modules/catalog";
import { PluginAgentRegistry } from "../src/modules/catalog/plugin-agent.registry";
import { AppInstallation } from "../src/modules/catalog/domain/app/app-installation";
import { AppManifest } from "../src/modules/catalog/domain/app/app-manifest";
import type { AppRepository } from "../src/modules/catalog/domain/app/app.repository";
import { parseFellowAppJson } from "../src/modules/catalog/domain/git-connection/fellow-app-manifest.policy";
import { CatalogItem } from "../src/modules/catalog/domain/item/catalog-item";
import type {
  CatalogItemRepository,
  SkillFileInput,
} from "../src/modules/catalog/domain/item/catalog-item.repository";
import type { AuthPrincipal, IdentityFacade, UserSummary } from "../src/modules/identity";

describe("ADR-0014 통합 플러그인 카탈로그 & 에이전트 N:M 연결", () => {
  const now = new Date("2026-12-28T07:00:00Z");
  const clock: Clock = { now: () => now };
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

  function createPluginHarness(options?: {
    pluginAgentRegistry?: PluginAgentRegistry;
    users?: UserSummary[];
  }) {
    const items = new Map<string, CatalogItem>();
    const manifests = new Map<string, AppManifest>();
    const skillFiles = new Map<string, SkillFileInput[]>();
    const installs: AppInstallation[] = [];
    const auditLogs: Array<{ action: string; appSlug?: string | null }> = [];
    const usersById = new Map((options?.users ?? []).map((u) => [u.id, u]));
    const provisionSpy = vi.fn(async (params: { appSlug: string }) => ({
      clientId: `client-${params.appSlug}`,
      clientSecret: "secret-xyz",
      appSlug: params.appSlug,
      allowedOrigins: [],
      allowedScopes: ["identity:read"] as const,
    }));

    const itemRepo: CatalogItemRepository = {
      findByCanonicalKey: async (key) =>
        [...items.values()].find((i) => i.canonicalKey === key && !i.deletedAt) ?? null,
      findById: async (id) => items.get(id) ?? null,
      findIdMapByCanonicalKeys: async () => new Map(),
      listAllActive: async () => [...items.values()].filter((i) => !i.deletedAt),
      listActiveBySlug: async (slug) =>
        [...items.values()].filter((i) => i.slug === slug.trim().toLowerCase() && !i.deletedAt),
      listBySourceRepoId: async () => [],
      save: async (item) => {
        items.set(item.id, item);
      },
      replaceSkillFiles: async (itemId, files) => {
        skillFiles.set(itemId, [...files]);
      },
      upsertSkillFile: async (itemId, file) => {
        const list = [...(skillFiles.get(itemId) ?? [])];
        const idx = list.findIndex((f) => f.relPath === file.relPath);
        if (idx >= 0) list[idx] = file;
        else list.push(file);
        skillFiles.set(itemId, list);
      },
      deleteSkillFile: async (itemId, relPath) => {
        const list = skillFiles.get(itemId) ?? [];
        const next = list.filter((f) => f.relPath !== relPath);
        skillFiles.set(itemId, next);
        return next.length !== list.length;
      },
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
        const idx = installs.findIndex((i) => i.id === inst.id);
        if (idx >= 0) installs[idx] = inst;
        else installs.push(inst);
      },
      deleteInstallation: async ({ catalogItemId, scope, userId }) => {
        const before = installs.length;
        const kept = installs.filter(
          (i) =>
            !(
              i.catalogItemId === catalogItemId &&
              i.scope === scope &&
              (scope === "org" || i.userId === userId)
            ),
        );
        installs.splice(0, installs.length, ...kept);
        return kept.length !== before;
      },
      listFavoritesForUser: async () => [],
      addFavorite: async () => undefined,
      removeFavorite: async () => false,
      reorderFavorites: async () => undefined,
      listSidebarPrefsForUser: async () => [],
      upsertSidebarPrefs: async () => undefined,
      deleteSidebarPref: async () => false,
      deleteAllSidebarPrefs: async () => undefined,
    };

    const catalogQuery = {
      findDetailByCanonicalKey: async (canonicalKey: string) => {
        const item = [...items.values()].find((i) => i.canonicalKey === canonicalKey && !i.deletedAt);
        const files = item ? (skillFiles.get(item.id) ?? []) : [];
        return {
          refs: [{ targetEntityKey: "product.demo", refField: "product" }],
          files: files.map((f) => ({
            relPath: f.relPath,
            contentHash: f.contentHash,
            blobSha256: f.blobSha256,
            mimeType: f.mimeType,
            sizeBytes: f.sizeBytes,
            isBinary: f.isBinary,
            executable: f.executable,
            lineCount: f.lineCount,
            downloadUrl: `/api/v1/catalog/skills/${item?.slug ?? ""}/file/raw?path=${encodeURIComponent(f.relPath)}`,
            updatedAt: now.toISOString(),
          })),
          bundleMembers: [],
        };
      },
      findSkillFile: async (
        slug: string,
        relPath: string,
        opts?: { itemType?: string },
      ): Promise<CatalogSkillFileDetail | null> => {
        const item = [...items.values()].find(
          (i) =>
            !i.deletedAt &&
            i.slug === slug &&
            (!opts?.itemType || i.itemType === opts.itemType),
        );
        if (!item) return null;
        const f = (skillFiles.get(item.id) ?? []).find((x) => x.relPath === relPath);
        if (!f) return null;
        return {
          relPath: f.relPath,
          content: f.content,
          contentHash: f.contentHash,
          blobSha256: f.blobSha256,
          mimeType: f.mimeType,
          sizeBytes: f.sizeBytes,
          isBinary: f.isBinary,
          executable: f.executable,
          lineCount: f.lineCount,
          downloadUrl: `/api/v1/catalog/skills/${item.slug}/file/raw?path=${encodeURIComponent(f.relPath)}`,
          updatedAt: now.toISOString(),
        };
      },
      listItemIdsWithSkillFiles: async () =>
        [...skillFiles.entries()].filter(([, list]) => list.length > 0).map(([id]) => id),
      listActiveBundleMemberships: async () => [],
    } as unknown as CatalogQuery;

    const identityFacade = {
      listUserRoleIds: async () => [],
      findUsersByIds: async (ids: ReadonlyArray<string>) => {
        const map = new Map<string, UserSummary>();
        for (const id of ids) {
          const u = usersById.get(id);
          if (u) map.set(id, u);
        }
        return map;
      },
      provisionOAuthClient: provisionSpy,
      syncOAuthClient: async () => undefined,
    } as unknown as IdentityFacade;

    const auditFacade: AuditFacade = {
      record: async (entry) => {
        auditLogs.push({ action: entry.action, appSlug: entry.appSlug });
      },
    } as AuditFacade;

    const service = new PluginService(
      tx,
      clock,
      itemRepo,
      appRepo,
      catalogQuery,
      identityFacade,
      auditFacade,
      options?.pluginAgentRegistry,
    );

    const seedApp = (params: {
      id: string;
      slug: string;
      title: string;
      authMode?: "none" | "oauth";
      approvalStatus?: "approved" | "pending_install" | "pending_reapproval";
      allowedGroupIds?: string[];
      installed?: boolean;
      isFeatured?: boolean;
    }) => {
      const item = CatalogItem.create({
        id: params.id,
        itemType: "app",
        slug: params.slug,
        title: params.title,
        description: `${params.title} 설명`,
        visibility: "org_private",
        origin: "local",
        feedSourceId: null,
        sourceOrigin: "org",
        isFeatured: params.isFeatured ?? false,
        audience: "all",
        autonomy: null,
        tier: null,
        status: params.approvalStatus === "pending_install" ? "needs-review" : "verified",
        version: "1.0.0",
        iconUrl: null,
        homepageUrl: null,
        screenshots: [],
        activation: {},
        tags: ["collab"],
        spec: { redirectUris: ["https://app.example.org/callback"] },
        contentBody: null,
        actorId: adminPrincipal.userId,
        now,
      });
      const manifest = AppManifest.create({
        catalogItemId: item.id,
        launchUrl: `https://${params.slug}.example.org/launch`,
        mcpUrl: `https://${params.slug}.example.org/mcp`,
        authMode: params.authMode ?? "oauth",
        requestedScopes: params.authMode === "none" ? [] : ["identity:read"],
        allowedGroupIds: params.allowedGroupIds ?? [],
        capabilities: ["ui", "mcp"],
        approvalStatus: params.approvalStatus ?? "approved",
        now,
      });
      items.set(item.id, item);
      manifests.set(item.id, manifest);
      if (params.installed) {
        installs.push(
          AppInstallation.create({
            id: `inst-${params.id}`,
            catalogItemId: item.id,
            scope: "org",
            userId: null,
            pinned: false,
            now,
          }),
        );
      }
    };

    const seedSkill = (params: {
      id: string;
      slug: string;
      title: string;
      contentBody: string;
      sourceOrigin?: "official" | "org";
      installed?: boolean;
    }) => {
      const item = CatalogItem.create({
        id: params.id,
        itemType: "skill",
        slug: params.slug,
        title: params.title,
        description: `${params.title} 스킬`,
        visibility: "public",
        origin: "synced",
        feedSourceId: null,
        sourceOrigin: params.sourceOrigin ?? "official",
        audience: "dev",
        autonomy: null,
        tier: null,
        status: "verified",
        version: "1.0.0",
        iconUrl: null,
        homepageUrl: null,
        screenshots: [],
        activation: {},
        tags: ["dev"],
        spec: {},
        contentBody: params.contentBody,
        actorId: null,
        now,
      });
      items.set(item.id, item);
      if (params.installed) {
        installs.push(
          AppInstallation.create({
            id: `inst-${params.id}`,
            catalogItemId: item.id,
            scope: "org",
            userId: null,
            pinned: false,
            now,
          }),
        );
      }
    };

    return { service, seedApp, seedSkill, auditLogs, provisionSpy };
  }

  it("목록 필터·비관리자 접근 제어·추천 항목·토큰 추정치를 정확히 반환한다", async () => {
    const h = createPluginHarness();
    h.seedApp({ id: "app-1", slug: "leave-app", title: "연차 관리", installed: true, isFeatured: true });
    h.seedApp({
      id: "app-2",
      slug: "pending-app",
      title: "승인 대기 앱",
      approvalStatus: "pending_install",
      installed: false,
    });
    h.seedApp({
      id: "app-3",
      slug: "secret-app",
      title: "임원 전용 앱",
      allowedGroupIds: ["role-exec"],
      installed: true,
    });
    h.seedSkill({
      id: "skill-1",
      slug: "code-review",
      title: "코드 리뷰",
      contentBody: "abcdefghij", // 10자 -> ceil(10/4) = 3
      installed: true,
    });

    const adminList = await h.service.listPlugins(adminPrincipal, {
      tab: "browse",
      category: "all",
      capability: "all",
      source: "all",
    });
    expect(adminList.items).toHaveLength(4);
    expect(adminList.pendingApprovalCount).toBe(1);
    expect(adminList.featured?.slug).toBe("leave-app");
    expect(adminList.counts).toEqual({ all: 4, installed: 3 });

    const memberList = await h.service.listPlugins(memberPrincipal, {
      tab: "browse",
      category: "all",
      capability: "all",
      source: "all",
    });
    expect(memberList.items.map((i) => i.slug).sort()).toEqual(["code-review", "leave-app"]);
    expect(memberList.pendingApprovalCount).toBe(0);

    const skillSummary = memberList.items.find((i) => i.slug === "code-review")!;
    expect(skillSummary.category).toBe("dev");
    expect(skillSummary.capabilities).toEqual(["skill"]);
    expect(skillSummary.contextTokenEstimate).toBe(3);

    const installedOnly = await h.service.listPlugins(memberPrincipal, {
      tab: "installed",
      category: "collab",
      capability: "mcp",
      source: "org",
    });
    expect(installedOnly.items.map((i) => i.slug)).toEqual(["leave-app"]);
  });

  it("pending_install 앱 설치 시 승인 + OAuth 발급 + 감사 로그를 기록하고 해제도 동작한다", async () => {
    const h = createPluginHarness();
    h.seedApp({
      id: "app-pending",
      slug: "new-hr",
      title: "신규 HR",
      authMode: "oauth",
      approvalStatus: "pending_install",
      installed: false,
    });

    const before = await h.service.getPluginDetail(adminPrincipal, "new-hr");
    expect(before.installed).toBe(false);
    expect(before.connectionSummary).toEqual({
      connected: false,
      label: "관리자 승인 대기 중",
      detail: "new-hr.example.org",
    });

    const installed = await h.service.installPlugin(adminPrincipal, "new-hr", {
      itemType: "app",
      pinned: true,
    });
    expect(installed.plugin.installed).toBe(true);
    expect(installed.plugin.installStatus).toBe("installed");
    expect(installed.plugin.connectionSummary).toEqual({
      connected: true,
      label: "OAuth 2.0 SSO 연결됨",
      detail: "new-hr.example.org",
    });
    expect(installed.oauthCredentials).toEqual({
      clientId: "client-new-hr",
      clientSecret: "secret-xyz",
    });
    expect(h.provisionSpy).toHaveBeenCalledTimes(1);
    expect(h.auditLogs).toContainEqual({ action: "plugin.installed", appSlug: "new-hr" });

    await h.service.uninstallPlugin(adminPrincipal, "new-hr", "app");
    const after = await h.service.getPluginDetail(adminPrincipal, "new-hr");
    expect(after.installed).toBe(false);
    expect(h.auditLogs).toContainEqual({ action: "plugin.uninstalled", appSlug: "new-hr" });
  });

  it("에이전트 N:M 연결 조회·변경 및 disabledEquipmentKeys 정합성 동기화가 동작한다", async () => {
    const orgAgentA = AssistantProfile.createBot({
      id: "00000000-0000-4000-8000-000000000101",
      scope: "org",
      ownerUserId: adminPrincipal.userId,
      name: "리서치 봇",
      disabledEquipmentKeys: ["app.leave-app"],
      now,
    });
    const orgAgentB = AssistantProfile.createBot({
      id: "00000000-0000-4000-8000-000000000102",
      scope: "org",
      ownerUserId: adminPrincipal.userId,
      name: "개발 봇",
      now,
    });

    const profiles = new Map<string, AssistantProfile>([
      [orgAgentA.id, orgAgentA],
      [orgAgentB.id, orgAgentB],
    ]);
    const equipments: StoredAssistantEquipment[] = [];

    const repo = {
      listOrgProfiles: async () => [...profiles.values()],
      findProfileById: async (id: string) => profiles.get(id) ?? null,
      saveProfile: async (p: AssistantProfile) => {
        profiles.set(p.id, p);
      },
      listEquipments: async (profileId: string) =>
        equipments.filter((e) => e.profileId === profileId),
      listEquipmentsByCanonicalKey: async (canonicalKey: string) =>
        equipments.filter((e) => e.canonicalKey === canonicalKey),
      upsertEquipment: async (params: {
        id: string;
        profileId: string;
        itemType: StoredAssistantEquipment["itemType"];
        canonicalKey: string;
        enabled?: boolean;
        permissionMode?: StoredAssistantEquipment["permissionMode"];
        now: Date;
      }) => {
        const existing = equipments.find(
          (e) => e.profileId === params.profileId && e.canonicalKey === params.canonicalKey,
        );
        if (existing) {
          existing.enabled = params.enabled ?? true;
          existing.permissionMode = params.permissionMode ?? existing.permissionMode;
          existing.updatedAt = params.now;
        } else {
          equipments.push({
            id: params.id,
            profileId: params.profileId,
            itemType: params.itemType,
            canonicalKey: params.canonicalKey,
            enabled: params.enabled ?? true,
            permissionMode: params.permissionMode ?? "ask_write",
            createdAt: params.now,
            updatedAt: params.now,
          });
        }
      },
    } as unknown as AssistantRepository;

    const catalog = {
      resolvePluginBySlug: async (slug: string) =>
        slug === "leave-app"
          ? {
              id: "app-1",
              slug: "leave-app",
              itemType: "app" as const,
              canonicalKey: "app.leave-app",
              title: "연차 관리",
              mcpUrl: "https://leave-app.example.org/mcp",
              installed: true,
            }
          : null,
    } as unknown as CatalogFacade;

    const bindingService = new PluginBindingService(repo, catalog, tx, clock);

    const initialMemberView = await bindingService.listPluginAgents(memberPrincipal, "leave-app");
    expect(initialMemberView.canManage).toBe(false);
    expect(initialMemberView.agentConnectable).toBe(true);
    expect(initialMemberView.hasSkill).toBe(false);
    expect(initialMemberView.hasMcp).toBe(true);
    expect(initialMemberView.agents).toHaveLength(2);
    expect(initialMemberView.agents[0]).toMatchObject({
      agentId: orgAgentA.id,
      enabled: false,
      permissionMode: "ask_write",
      updatedAt: null,
      agentCapabilities: ["fellow-core", "mcp:leave-app"],
      eligibleSkillCount: 0,
      totalSkillCount: 0,
      ineligibleSkills: [],
    });

    const updated = await bindingService.updatePluginAgentBinding("leave-app", orgAgentA.id, {
      enabled: true,
      permissionMode: "read_only",
    });
    expect(updated.enabled).toBe(true);
    expect(updated.permissionMode).toBe("read_only");
    expect(updated.updatedAt).toBe(now.toISOString());
    expect(profiles.get(orgAgentA.id)?.disabledEquipmentKeys).toEqual([]);

    const partial = await bindingService.updatePluginAgentBinding("leave-app", orgAgentA.id, {
      permissionMode: "auto_allow",
    });
    expect(partial.enabled).toBe(true);
    expect(partial.permissionMode).toBe("auto_allow");

    const afterAdminView = await bindingService.listPluginAgents(adminPrincipal, "leave-app");
    expect(afterAdminView.canManage).toBe(true);
    expect(afterAdminView.agents.find((a) => a.agentId === orgAgentA.id)?.permissionMode).toBe(
      "auto_allow",
    );
  });

  it("커스텀 역할(member + apps.approve)도 승인 대기 앱을 목록·상세에서 조회할 수 있다", async () => {
    const h = createPluginHarness();
    h.seedApp({
      id: "app-custom-pending",
      slug: "custom-pending",
      title: "커스텀 승인 대기 앱",
      approvalStatus: "pending_install",
      installed: false,
    });

    const approverMember: AuthPrincipal = {
      ...memberPrincipal,
      userId: "00000000-0000-4000-8000-000000000009",
      permissions: ["apps.use", "apps.approve"],
    };

    const list = await h.service.listPlugins(approverMember, {
      tab: "browse",
      category: "all",
      capability: "all",
      source: "all",
    });
    expect(list.pendingApprovalCount).toBe(1);
    expect(list.items.map((i) => i.slug)).toEqual(["custom-pending"]);

    const detail = await h.service.getPluginDetail(approverMember, "custom-pending");
    expect(detail.installStatus).toBe("pending_install");

    await expect(h.service.getPluginDetail(memberPrincipal, "custom-pending")).rejects.toThrow();
  });

  it("resolveEquipmentsForRun은 미설치·미승인 app 플러그인 MCP를 연결하지 않고, 설치된 UI 전용 앱 메타데이터는 equippedApps로 반환한다", async () => {
    const { AssistantService } = await import(
      "../src/modules/assistant/application/chat/assistant.service"
    );
    const resolvePluginBySlug = vi.fn(async (slug: string) => {
      if (slug === "uninstalled-app") {
        return {
          id: "app-u",
          slug,
          itemType: "app" as const,
          canonicalKey: "app.uninstalled-app",
          title: "미설치 앱",
          mcpUrl: "https://uninstalled.example.org/mcp",
          installed: false,
        };
      }
      if (slug === "ui-only-app") {
        return {
          id: "app-ui",
          slug,
          itemType: "app" as const,
          canonicalKey: "app.ui-only-app",
          title: "해키스튜디오 UI",
          description: "디자인 시스템",
          launchUrl: "https://ui.haekii.org/",
          mcpUrl: null,
          installed: true,
        };
      }
      return {
        id: "app-i",
        slug,
        itemType: "app" as const,
        canonicalKey: "app.installed-app",
        title: "설치 앱",
        mcpUrl: "https://installed.example.org/mcp",
        installed: true,
      };
    });

    const service = Object.create(AssistantService.prototype) as {
      catalog: CatalogFacade;
      resolveEquipmentsForRun: (
        equipments: ReadonlyArray<{
          itemType: StoredAssistantEquipment["itemType"];
          canonicalKey: string;
          enabled: boolean;
          permissionMode: StoredAssistantEquipment["permissionMode"];
        }>,
        principal: AuthPrincipal,
      ) => Promise<{
        equippedApps: Array<{
          canonicalKey: string;
          slug: string;
          title: string;
          description: string;
          launchUrl: string | null;
        }>;
        remoteMcpTargets: Array<{ canonicalKey: string; url: string; permissionMode?: string }>;
      }>;
    };
    service.catalog = { resolvePluginBySlug } as unknown as CatalogFacade;

    const resolved = await service.resolveEquipmentsForRun(
      [
        {
          itemType: "app",
          canonicalKey: "app.uninstalled-app",
          enabled: true,
          permissionMode: "auto_allow",
        },
        {
          itemType: "app",
          canonicalKey: "app.ui-only-app",
          enabled: true,
          permissionMode: "ask_write",
        },
        {
          itemType: "app",
          canonicalKey: "app.installed-app",
          enabled: true,
          permissionMode: "read_only",
        },
      ],
      adminPrincipal,
    );

    expect(resolved.remoteMcpTargets).toEqual([
      {
        canonicalKey: "app.installed-app",
        title: "설치 앱",
        transport: "http",
        url: "https://installed.example.org/mcp",
        permissionMode: "read_only",
      },
    ]);
    expect(resolved.equippedApps).toEqual([
      {
        canonicalKey: "app.ui-only-app",
        slug: "ui-only-app",
        title: "해키스튜디오 UI",
        description: "디자인 시스템",
        launchUrl: "https://ui.haekii.org/",
      },
    ]);
  });

  it("read_only 권한 모드의 쓰기성 MCP 도구 판별이 동작한다", () => {
    expect(AiSdkMcpClient.isWriteTool("create_issue", "새 이슈를 생성합니다")).toBe(true);
    expect(AiSdkMcpClient.isWriteTool("deleteRecord")).toBe(true);
    expect(AiSdkMcpClient.isWriteTool("issues_delete", "레코드 삭제")).toBe(true);
    expect(AiSdkMcpClient.isWriteTool("list_issues", "이슈 목록을 조회합니다")).toBe(false);
    expect(AiSdkMcpClient.isWriteTool("getUserProfile", "사용자 프로필을 조회합니다")).toBe(false);
  });

  it("AppManifest와 fellow-app.json 매니페스트 정책이 skill 역량을 허용한다", () => {
    const manifest = AppManifest.create({
      catalogItemId: "app-skill-1",
      launchUrl: "https://ui.example.org/",
      authMode: "none",
      capabilities: ["ui", "skill"],
      now,
    });
    expect(manifest.capabilities).toEqual(["ui", "skill"]);

    const parsed = parseFellowAppJson(
      JSON.stringify({
        slug: "unified-ui",
        title: "통합 UI",
        description: "UI + 스킬 통합 앱",
        launchUrl: "https://ui.example.org/",
        capabilities: ["ui", "skill", "a2ui"],
      }),
      "fellow-app.json",
    );
    expect(parsed.capabilities).toEqual(["ui", "skill", "a2ui"]);
  });

  it("통합 app 플러그인의 상세(connectedAgents·creator·accountSummary) 및 스킬 파일 CRUD가 동작한다", async () => {
    const registry = new PluginAgentRegistry();
    const bot = AssistantProfile.createBot({
      id: "00000000-0000-4000-8000-000000000201",
      scope: "org",
      ownerUserId: adminPrincipal.userId,
      name: "안녕봇",
      now,
    });
    const assistantRepo = {
      listEquipmentsByCanonicalKey: async (canonicalKey: string) =>
        canonicalKey === "app.haekiiui"
          ? [
              {
                id: "eq-1",
                profileId: bot.id,
                itemType: "app" as const,
                canonicalKey: "app.haekiiui",
                enabled: true,
                permissionMode: "read_only" as const,
                createdAt: now,
                updatedAt: now,
              },
            ]
          : [],
      findProfilesByIds: async () => [bot],
    } as unknown as AssistantRepository;
    registry.register(new PluginAgentContributorImpl(assistantRepo, tx));

    const h = createPluginHarness({
      pluginAgentRegistry: registry,
      users: [
        {
          id: adminPrincipal.userId,
          email: adminPrincipal.email,
          displayName: "빌더 관리자",
          title: "플랫폼 리드",
          role: "admin",
        },
      ],
    });
    h.seedApp({
      id: "app-haekiiui",
      slug: "haekiiui",
      title: "Haekii UI",
      authMode: "none",
      installed: true,
    });

    await h.service.upsertPluginSkillFile(adminPrincipal, "haekiiui", {
      relPath: "SKILL.md",
      content: "# Haekii UI\n디자인 시스템 가이드",
    });
    await h.service.upsertPluginSkillFile(adminPrincipal, "haekiiui", {
      relPath: "references/tokens.md",
      content: "# Tokens\n--hkui-thm-primary",
    });

    const detail = await h.service.getPluginDetail(adminPrincipal, "haekiiui");
    expect(detail.hasSkill).toBe(true);
    expect(detail.capabilities).toContain("skill");
    expect(detail.contentBody).toContain("# Haekii UI");
    expect(detail.files.map((f) => f.relPath)).toEqual(["references/tokens.md"]);
    expect(detail.hasAccount).toBe(false);
    expect(detail.connectedAgents).toHaveLength(1);
    expect(detail.connectedAgents[0]).toMatchObject({
      agentId: bot.id,
      name: "안녕봇",
      enabled: true,
      permissionMode: "read_only",
    });
    expect(detail.creator).toMatchObject({
      userId: adminPrincipal.userId,
      displayName: "빌더 관리자",
      title: "플랫폼 리드",
      handle: "@admin",
    });

    const skillDoc = await h.service.getPluginSkillFile(adminPrincipal, "haekiiui", "SKILL.md");
    expect(skillDoc.content).toContain("디자인 시스템 가이드");
    const refDoc = await h.service.getPluginSkillFile(
      adminPrincipal,
      "haekiiui",
      "references/tokens.md",
    );
    expect(refDoc.content).toContain("--hkui-thm-primary");

    await h.service.deletePluginSkillFile(adminPrincipal, "haekiiui", "references/tokens.md");
    const afterDelete = await h.service.getPluginSkillFiles(adminPrincipal, "haekiiui");
    expect(afterDelete.files).toEqual([]);
  });

  it("CatalogFacadeImpl.getSkillDetail은 skill 역량을 가진 app 플러그인을 우선 해석하고 레거시 skill로 폴백한다", async () => {
    const appWithSkill: CatalogItemDetail = {
      id: "app-1",
      itemType: "app",
      slug: "haekiiui",
      canonicalKey: "app.haekiiui",
      title: "Haekii UI",
      description: "통합 UI 앱",
      visibility: "public",
      origin: "local",
      sourceOrigin: "org",
      sourceRepoId: null,
      sourcePath: null,
      audience: "all",
      runtime: "universal",
      autonomy: null,
      tier: null,
      status: "verified",
      version: "0.14.4",
      iconUrl: null,
      homepageUrl: "https://ui.haekii.org/",
      screenshots: [],
      tags: [],
      feedSourceId: null,
      activation: {},
      spec: { capabilities: ["ui", "skill"] },
      contentBody: "# Haekii UI Skill",
      refs: [],
      files: [],
      bundleMembers: [],
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    const legacySkill: CatalogItemDetail = {
      ...appWithSkill,
      id: "skill-1",
      itemType: "skill",
      slug: "legacy-only",
      canonicalKey: "skill.legacy-only",
      title: "레거시 스킬",
      spec: {},
      contentBody: "# Legacy Skill",
    };

    const facade = new CatalogFacadeImpl(
      {
        findDetailByCanonicalKey: async (key: string) => {
          if (key === "app.haekiiui") return appWithSkill;
          if (key === "skill.legacy-only") return legacySkill;
          return null;
        },
      } as never,
      {} as never,
      {} as never,
    );

    const unified = await facade.getSkillDetail("haekiiui", adminPrincipal);
    expect(unified?.canonicalKey).toBe("app.haekiiui");
    expect(unified?.contentBody).toBe("# Haekii UI Skill");

    const fallback = await facade.getSkillDetail("legacy-only", adminPrincipal);
    expect(fallback?.canonicalKey).toBe("skill.legacy-only");
  });

  it("resolveEquipmentsForRun은 hasSkill=true인 통합 app 플러그인을 equippedSkills로 주입하고 인앱 안내 경고를 붙이지 않는다", async () => {
    const { AssistantService } = await import(
      "../src/modules/assistant/application/chat/assistant.service"
    );
    const service = Object.create(AssistantService.prototype) as {
      catalog: CatalogFacade;
      resolveEquipmentsForRun: (
        equipments: ReadonlyArray<{
          itemType: StoredAssistantEquipment["itemType"];
          canonicalKey: string;
          enabled: boolean;
          permissionMode: StoredAssistantEquipment["permissionMode"];
        }>,
        principal: AuthPrincipal,
      ) => Promise<{
        equippedSkills: Array<{
          canonicalKey: string;
          slug: string;
          title: string;
          description: string;
          launchUrl?: string | null;
        }>;
        equippedApps: Array<{ canonicalKey: string }>;
        remoteMcpTargets: Array<{ canonicalKey: string; url: string }>;
      }>;
    };
    service.catalog = {
      resolvePluginBySlug: async (slug: string) =>
        slug === "haekiiui"
          ? {
              id: "app-ui-skill",
              slug: "haekiiui",
              itemType: "app" as const,
              canonicalKey: "app.haekiiui",
              title: "Haekii UI",
              description: "디자인 시스템",
              launchUrl: "https://ui.haekii.org/",
              mcpUrl: null,
              capabilities: ["ui", "skill"],
              hasSkill: true,
              contentBody: "# Haekii UI",
              skillFileCount: 5,
              installed: true,
            }
          : null,
    } as unknown as CatalogFacade;

    const resolved = await service.resolveEquipmentsForRun(
      [
        {
          itemType: "app",
          canonicalKey: "app.haekiiui",
          enabled: true,
          permissionMode: "read_only",
        },
      ],
      adminPrincipal,
    );

    expect(resolved.equippedSkills).toEqual([
      {
        canonicalKey: "app.haekiiui",
        slug: "haekiiui",
        title: "Haekii UI",
        description: "디자인 시스템 [권한: 읽기 전용]",
        launchUrl: "https://ui.haekii.org/",
      },
    ]);
    expect(resolved.equippedApps).toEqual([]);
    expect(resolved.remoteMcpTargets).toEqual([]);
  });
});
