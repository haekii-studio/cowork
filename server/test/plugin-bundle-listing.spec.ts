import { describe, expect, it } from "vitest";
import type { Clock } from "../src/shared/domain/clock";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import type { AuditFacade } from "../src/modules/audit";
import type { CatalogQuery } from "../src/modules/catalog/application/catalog.query";
import { PluginService } from "../src/modules/catalog/application/plugin/plugin.service";
import type { CatalogItemSummary, CatalogItemType } from "../src/modules/catalog";
import { AppInstallation } from "../src/modules/catalog/domain/app/app-installation";
import { AppManifest } from "../src/modules/catalog/domain/app/app-manifest";
import type { AppRepository } from "../src/modules/catalog/domain/app/app.repository";
import { CatalogItem } from "../src/modules/catalog/domain/item/catalog-item";
import type {
  CatalogItemRepository,
  SkillFileInput,
} from "../src/modules/catalog/domain/item/catalog-item.repository";
import type { AuthPrincipal, IdentityFacade } from "../src/modules/identity";

describe("번들 소속 스킬·가이드 최상위 목록 숨김 및 번들 구성품 상세 반환", () => {
  const now = new Date("2026-12-29T08:00:00Z");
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

  function createHarness() {
    const items = new Map<string, CatalogItem>();
    const manifests = new Map<string, AppManifest>();
    const installs: AppInstallation[] = [];
    const skillFiles = new Map<string, SkillFileInput[]>();
    const bundleEdges: Array<{ bundleItemId: string; memberItemId: string }> = [];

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
      upsertSkillFile: async () => undefined,
      deleteSkillFile: async () => false,
      replaceEntityRefs: async () => undefined,
      replaceBundleMembers: async (bundleItemId, memberItemIds) => {
        for (let i = bundleEdges.length - 1; i >= 0; i--) {
          if (bundleEdges[i]!.bundleItemId === bundleItemId) {
            bundleEdges.splice(i, 1);
          }
        }
        for (const memberItemId of memberItemIds) {
          bundleEdges.push({ bundleItemId, memberItemId });
        }
      },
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

    const catalogQuery = {
      findDetailByCanonicalKey: async (canonicalKey: string) => {
        const item = [...items.values()].find((i) => i.canonicalKey === canonicalKey && !i.deletedAt);
        if (!item) return null;
        const files = skillFiles.get(item.id) ?? [];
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
          spec: {},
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
            updatedAt: now.toISOString(),
          })),
          bundleMembers: members,
          createdAt: now.toISOString(),
        };
      },
      listItemIdsWithSkillFiles: async () =>
        [...skillFiles.entries()].filter(([, list]) => list.length > 0).map(([id]) => id),
      listActiveBundleMemberships: async () =>
        bundleEdges.filter((edge) => {
          const bundle = items.get(edge.bundleItemId);
          const member = items.get(edge.memberItemId);
          return (
            Boolean(bundle && bundle.itemType === "bundle" && !bundle.deletedAt) &&
            Boolean(member && !member.deletedAt)
          );
        }),
    } as unknown as CatalogQuery;

    const identityFacade = {
      listUserRoleIds: async () => [],
      findUsersByIds: async () => new Map(),
      provisionOAuthClient: async () => {
        throw new Error("unexpected");
      },
      syncOAuthClient: async () => undefined,
    } as unknown as IdentityFacade;

    const auditFacade = { record: async () => undefined } as unknown as AuditFacade;

    const service = new PluginService(
      tx,
      clock,
      itemRepo,
      appRepo,
      catalogQuery,
      identityFacade,
      auditFacade,
    );

    const seedItem = (params: {
      id: string;
      itemType: CatalogItemType;
      slug: string;
      title: string;
      description?: string;
      version?: string;
      contentBody?: string | null;
      installed?: boolean;
      hasExtraFiles?: boolean;
      spec?: Record<string, unknown>;
      deleted?: boolean;
    }) => {
      const item = CatalogItem.create({
        id: params.id,
        itemType: params.itemType,
        slug: params.slug,
        title: params.title,
        description: params.description ?? `${params.title} 설명`,
        visibility: "public",
        origin: "synced",
        feedSourceId: null,
        sourceOrigin: "official",
        audience: "all",
        autonomy: null,
        tier: null,
        status: "verified",
        version: params.version ?? "1.0.0",
        iconUrl: null,
        homepageUrl: null,
        screenshots: [],
        activation: {},
        tags: [],
        spec: params.spec ?? {},
        contentBody: params.contentBody ?? null,
        actorId: null,
        now,
      });
      if (params.deleted) {
        item.softDelete(null, now);
      }
      items.set(item.id, item);

      if (params.itemType === "app") {
        manifests.set(
          item.id,
          AppManifest.create({
            catalogItemId: item.id,
            launchUrl: `https://${params.slug}.example.org/`,
            authMode: "none",
            capabilities: ["ui"],
            approvalStatus: "approved",
            now,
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
            now,
          }),
        );
      }
      if (params.hasExtraFiles) {
        skillFiles.set(item.id, [
          {
            relPath: "references/guide.md",
            content: "# ref",
            contentHash: "abc123",
            blobSha256: null,
            mimeType: "text/markdown; charset=utf-8",
            sizeBytes: 5,
            isBinary: false,
            executable: false,
            lineCount: 1,
          },
        ]);
      }
      return item;
    };

    const linkBundle = (bundleItemId: string, memberItemId: string) => {
      bundleEdges.push({ bundleItemId, memberItemId });
    };

    return { service, seedItem, linkBundle };
  }

  it("번들에 묶인 스킬·가이드는 최상위 둘러보기·설치 목록에서 숨기고 앱·번들·독립 항목만 노출한다", async () => {
    const h = createHarness();
    const app = h.seedItem({
      id: "app-1",
      itemType: "app",
      slug: "ui-studio",
      title: "UI 스튜디오",
      installed: true,
    });
    const bundle = h.seedItem({
      id: "bundle-1",
      itemType: "bundle",
      slug: "starter-pack",
      title: "스타터 팩",
      installed: true,
    });
    const bundledGuide = h.seedItem({
      id: "guide-1",
      itemType: "guide",
      slug: "backend-guide",
      title: "백엔드 가이드",
      contentBody: "# 백엔드 규칙",
      installed: true,
    });
    const bundledSkill = h.seedItem({
      id: "skill-1",
      itemType: "skill",
      slug: "frontend-skill",
      title: "프론트엔드 스킬",
      contentBody: "# 프론트엔드 스킬",
      hasExtraFiles: true,
      installed: true,
    });
    const soloSkill = h.seedItem({
      id: "skill-solo",
      itemType: "skill",
      slug: "solo-skill",
      title: "독립 스킬",
      contentBody: "# 독립 스킬",
      installed: false,
    });
    const soloGuide = h.seedItem({
      id: "guide-solo",
      itemType: "guide",
      slug: "solo-guide",
      title: "독립 가이드",
      contentBody: "# 독립 가이드",
      installed: false,
    });
    const standaloneMcp = h.seedItem({
      id: "mcp-1",
      itemType: "mcp",
      slug: "issue-mcp",
      title: "이슈 MCP",
      spec: { url: "https://mcp.example.org/issues" },
      installed: false,
    });

    h.linkBundle(bundle.id, bundledGuide.id);
    h.linkBundle(bundle.id, bundledSkill.id);
    // 병합 스크립트 이후 app이 번들 구성품으로 연결되더라도 app은 독립 설치 단위로 계속 노출되어야 합니다.
    h.linkBundle(bundle.id, app.id);

    const browse = await h.service.listPlugins(adminPrincipal, {
      tab: "browse",
      category: "all",
      capability: "all",
      source: "all",
    });
    expect(browse.items.map((i) => i.canonicalKey).sort()).toEqual([
      app.canonicalKey,
      bundle.canonicalKey,
      soloGuide.canonicalKey,
      standaloneMcp.canonicalKey,
      soloSkill.canonicalKey,
    ]);
    expect(browse.counts).toEqual({ all: 5, installed: 2 });
    expect(browse.items.find((i) => i.slug === "starter-pack")?.memberCount).toBe(3);
    expect(browse.items.find((i) => i.slug === "ui-studio")?.memberCount).toBe(0);

    const installed = await h.service.listPlugins(adminPrincipal, {
      tab: "installed",
      category: "all",
      capability: "all",
      source: "all",
    });
    expect(installed.items.map((i) => i.canonicalKey).sort()).toEqual([
      app.canonicalKey,
      bundle.canonicalKey,
    ]);

    const skillFiltered = await h.service.listPlugins(adminPrincipal, {
      tab: "browse",
      category: "all",
      capability: "skill",
      source: "all",
    });
    expect(skillFiltered.items.map((i) => i.canonicalKey).sort()).toEqual([
      bundle.canonicalKey,
      soloGuide.canonicalKey,
      soloSkill.canonicalKey,
    ]);
  });

  it("번들 상세 조회는 구성품 메타데이터·hasSkillFiles·memberCount를 반환하고 개별 구성품 상세도 보존한다", async () => {
    const h = createHarness();
    const bundle = h.seedItem({
      id: "bundle-1",
      itemType: "bundle",
      slug: "starter-pack",
      title: "스타터 팩",
      version: "1.2.0",
    });
    const guide = h.seedItem({
      id: "guide-1",
      itemType: "guide",
      slug: "api-guide",
      title: "API 가이드",
      description: "API 규칙",
      version: "0.3.0",
      contentBody: "# API 규칙",
    });
    const skillWithFiles = h.seedItem({
      id: "skill-1",
      itemType: "skill",
      slug: "ui-skill",
      title: "UI 스킬",
      description: "UI 설계 스킬",
      version: "2.1.0",
      contentBody: "# UI 스킬",
      hasExtraFiles: true,
    });
    const deletedSkill = h.seedItem({
      id: "skill-del",
      itemType: "skill",
      slug: "old-skill",
      title: "삭제된 스킬",
      deleted: true,
    });

    h.linkBundle(bundle.id, guide.id);
    h.linkBundle(bundle.id, skillWithFiles.id);
    h.linkBundle(bundle.id, deletedSkill.id);

    const detail = await h.service.getPluginDetail(adminPrincipal, "starter-pack", "bundle");
    expect(detail.memberCount).toBe(2);
    expect(detail.bundleMembers).toHaveLength(2);
    expect(detail.bundleMembers[0]).toMatchObject({
      slug: "api-guide",
      itemType: "guide",
      title: "API 가이드",
      description: "API 규칙",
      version: "0.3.0",
      canonicalKey: "guide.api-guide",
      hasSkillFiles: false,
    });
    expect(detail.bundleMembers[1]).toMatchObject({
      slug: "ui-skill",
      itemType: "skill",
      title: "UI 스킬",
      description: "UI 설계 스킬",
      version: "2.1.0",
      canonicalKey: "skill.ui-skill",
      hasSkillFiles: true,
    });

    const memberDetail = await h.service.getPluginDetail(adminPrincipal, "ui-skill", "skill");
    expect(memberDetail.canonicalKey).toBe("skill.ui-skill");
    expect(memberDetail.files).toHaveLength(1);
  });

  it("검색어가 주어지면 번들 소속 스킬·가이드도 검색 결과로 반환하고 삭제된 번들 소속 항목은 숨기지 않는다", async () => {
    const h = createHarness();
    const activeBundle = h.seedItem({
      id: "bundle-active",
      itemType: "bundle",
      slug: "active-pack",
      title: "활성 팩",
    });
    const deletedBundle = h.seedItem({
      id: "bundle-deleted",
      itemType: "bundle",
      slug: "deleted-pack",
      title: "삭제된 팩",
      deleted: true,
    });
    const bundledSkill = h.seedItem({
      id: "skill-bundled",
      itemType: "skill",
      slug: "review-skill",
      title: "리뷰 스킬",
      installed: true,
    });
    const orphanSkill = h.seedItem({
      id: "skill-orphan",
      itemType: "skill",
      slug: "orphan-skill",
      title: "복구된 스킬",
    });

    h.linkBundle(activeBundle.id, bundledSkill.id);
    h.linkBundle(deletedBundle.id, orphanSkill.id);

    const browseNoQuery = await h.service.listPlugins(adminPrincipal, {
      tab: "browse",
      category: "all",
      capability: "all",
      source: "all",
    });
    expect(browseNoQuery.items.map((i) => i.slug).sort()).toEqual(["active-pack", "orphan-skill"]);

    const searchBrowse = await h.service.listPlugins(adminPrincipal, {
      tab: "browse",
      q: "review-skill",
      category: "all",
      capability: "all",
      source: "all",
    });
    expect(searchBrowse.items.map((i) => i.slug)).toEqual(["review-skill"]);

    const searchInstalled = await h.service.listPlugins(adminPrincipal, {
      tab: "installed",
      q: "리뷰 스킬",
      category: "all",
      capability: "all",
      source: "all",
    });
    expect(searchInstalled.items.map((i) => i.slug)).toEqual(["review-skill"]);
  });
});
