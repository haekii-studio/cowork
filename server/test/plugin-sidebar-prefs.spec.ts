import { describe, expect, it } from "vitest";
import type { Clock } from "../src/shared/domain/clock";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import type { AuditFacade } from "../src/modules/audit";
import type { AuthPrincipal, IdentityFacade } from "../src/modules/identity";
import type { CatalogQuery } from "../src/modules/catalog/application/catalog.query";
import { PluginService } from "../src/modules/catalog/application/plugin/plugin.service";
import { AppInstallation } from "../src/modules/catalog/domain/app/app-installation";
import type {
  AppRepository,
  UserPluginSidebarPrefRecord,
} from "../src/modules/catalog/domain/app/app.repository";
import { CatalogItem } from "../src/modules/catalog/domain/item/catalog-item";
import type { CatalogItemRepository } from "../src/modules/catalog/domain/item/catalog-item.repository";

const FIXED_NOW = new Date("2026-12-30T07:00:00.000Z");

const ADMIN: AuthPrincipal = {
  userId: "00000000-0000-4000-8000-000000000001",
  email: "admin@example.com",
  displayName: "Admin",
  role: "admin",
  permissions: ["apps.approve"],
  authType: "session",
  scopes: ["mcp:read", "catalog:read", "catalog:write"],
  allowedProjectIds: null,
};

const MEMBER: AuthPrincipal = {
  userId: "00000000-0000-4000-8000-000000000002",
  email: "member@example.com",
  displayName: "Member",
  role: "member",
  permissions: ["apps.use"],
  authType: "session",
  scopes: ["mcp:read", "catalog:read"],
  allowedProjectIds: null,
};

function makeItem(id: string, slug: string) {
  return CatalogItem.create({
    id,
    itemType: "skill",
    slug,
    title: slug,
    description: `${slug} 설명`,
    visibility: "org_private",
    origin: "synced",
    feedSourceId: null,
    audience: "all",
    autonomy: null,
    tier: null,
    status: "verified",
    version: "1.0.0",
    iconUrl: null,
    homepageUrl: null,
    screenshots: [],
    activation: {},
    tags: [],
    spec: {},
    contentBody: "# doc",
    actorId: ADMIN.userId,
    now: FIXED_NOW,
  });
}

describe("ADR-0021 팀 사이드바 기본값 + 개인 덮어쓰기 정책", () => {
  it("팀 기본 노출/순서를 개인 설정이 덮어쓰고, 초기화 시 팀 기본값으로 복귀한다", async () => {
    const itemA = makeItem("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "alpha");
    const itemB = makeItem("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "beta");
    const items = [itemA, itemB];
    const installs = new Map<string, AppInstallation>();
    const prefs = new Map<string, UserPluginSidebarPrefRecord>();

    installs.set(
      itemA.id,
      AppInstallation.create({
        id: "inst-a",
        catalogItemId: itemA.id,
        scope: "org",
        userId: null,
        sidebarVisible: true,
        sidebarOrder: 10,
        now: FIXED_NOW,
      }),
    );
    installs.set(
      itemB.id,
      AppInstallation.create({
        id: "inst-b",
        catalogItemId: itemB.id,
        scope: "org",
        userId: null,
        sidebarVisible: true,
        sidebarOrder: 20,
        now: FIXED_NOW,
      }),
    );

    const itemRepo = {
      async listAllActive() {
        return items;
      },
      async listActiveBySlug(slug: string) {
        return items.filter((i) => i.slug === slug.toLowerCase());
      },
      async findByCanonicalKey(key: string) {
        return items.find((i) => i.canonicalKey === key) ?? null;
      },
    } as unknown as CatalogItemRepository;

    const appRepo: AppRepository = {
      async findAppBySlug() {
        return null;
      },
      async listAllApps() {
        return [];
      },
      async listAppsBySourceRepoId() {
        return [];
      },
      async saveManifest() {},
      async listInstallationsForUser() {
        return [...installs.values()];
      },
      async listOrgInstallations() {
        return [...installs.values()];
      },
      async findInstallation(params) {
        const inst = installs.get(params.catalogItemId);
        return inst && inst.scope === params.scope ? inst : null;
      },
      async saveInstallation(inst) {
        installs.set(inst.catalogItemId, inst);
      },
      async deleteInstallation() {
        return false;
      },
      async listFavoritesForUser() {
        return [];
      },
      async addFavorite() {},
      async removeFavorite() {
        return false;
      },
      async reorderFavorites() {},
      async listSidebarPrefsForUser(userId) {
        return [...prefs.values()].filter((p) => p.userId === userId);
      },
      async upsertSidebarPrefs(userId, entries, now) {
        for (const e of entries) {
          const key = `${userId}:${e.catalogItemId}`;
          const prev = prefs.get(key);
          prefs.set(key, {
            userId,
            catalogItemId: e.catalogItemId,
            hidden: e.hidden !== undefined ? e.hidden : (prev?.hidden ?? null),
            position: e.position !== undefined ? e.position : (prev?.position ?? null),
            updatedAt: now,
          });
        }
      },
      async deleteSidebarPref(userId, catalogItemId) {
        return prefs.delete(`${userId}:${catalogItemId}`);
      },
      async deleteAllSidebarPrefs(userId) {
        for (const [k, v] of prefs) {
          if (v.userId === userId) prefs.delete(k);
        }
      },
    };

    const catalogQuery = {
      async listItemIdsWithSkillFiles() {
        return [];
      },
      async listActiveBundleMemberships() {
        return [];
      },
    } as unknown as CatalogQuery;

    const identityFacade = {
      async listUserRoleIds() {
        return [];
      },
    } as unknown as IdentityFacade;

    const tx: TxManager = {
      current: () => ({}) as never,
      inReadTx: (fn) => fn(),
      inWriteTx: (fn) => fn(),
    };
    const clock: Clock = { now: () => FIXED_NOW };
    const audit: AuditFacade = { record: async () => {} };

    const service = new PluginService(
      tx,
      clock,
      itemRepo,
      appRepo,
      catalogQuery,
      identityFacade,
      audit,
    );

    // 1. 멤버가 alpha를 개인 숨김, beta를 맨 앞(position=1)으로 덮어쓰기
    await service.updateSidebarPrefs(MEMBER, [
      { slug: "alpha", hidden: true },
      { slug: "beta", position: 1 },
    ]);

    const memberList = await service.listPlugins(MEMBER, {
      tab: "all",
      category: "all",
      capability: "all",
      source: "all",
    });
    const alphaMember = memberList.items.find((i) => i.slug === "alpha")!;
    const betaMember = memberList.items.find((i) => i.slug === "beta")!;
    expect(alphaMember.effectiveSidebarVisible).toBe(false);
    expect(alphaMember.sidebarHiddenByUser).toBe(true);
    expect(betaMember.effectiveSidebarOrder).toBe(1);

    // 2. 관리자가 팀 기본 순서를 변경해도 멤버의 명시적 숨김(hidden=true)은 유지된다
    await service.reorderSidebarDefaults(ADMIN, [
      { slug: "alpha", visible: true, order: 5 },
      { slug: "beta", visible: true, order: 50 },
    ]);
    const memberAfterTeamChange = await service.listPlugins(MEMBER, {
      tab: "all",
      category: "all",
      capability: "all",
      source: "all",
    });
    expect(memberAfterTeamChange.items.find((i) => i.slug === "alpha")?.effectiveSidebarVisible).toBe(
      false,
    );
    expect(memberAfterTeamChange.items.find((i) => i.slug === "alpha")?.teamSidebarOrder).toBe(5);

    // 3. 단건 초기화 시 즉시 팀 기본값으로 복귀
    await service.resetSidebarPref(MEMBER, "alpha");
    const afterReset = await service.listPlugins(MEMBER, {
      tab: "all",
      category: "all",
      capability: "all",
      source: "all",
    });
    expect(afterReset.items.find((i) => i.slug === "alpha")?.effectiveSidebarVisible).toBe(true);
    expect(afterReset.items.find((i) => i.slug === "alpha")?.effectiveSidebarOrder).toBe(5);
  });
});
