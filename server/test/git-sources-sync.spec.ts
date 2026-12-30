import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { BusinessException } from "../src/shared/error/business-exception";
import { CommonErrorCode } from "../src/shared/error/error-code";
import type { Clock } from "../src/shared/domain/clock";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import type { AuditFacade } from "../src/modules/audit";
import type { AuthPrincipal } from "../src/modules/identity";
import { AppController } from "../src/modules/catalog/application/app/app.controller";
import { CatalogErrorCode } from "../src/modules/catalog/application/catalog.error-code";
import { ContextDeliveryController } from "../src/modules/catalog/application/delivery/context-delivery.controller";
import { BuilderSourcesController } from "../src/modules/catalog/application/git-connection/builder-sources.controller";
import { PluginSyncService } from "../src/modules/catalog/application/git-connection/plugin-sync.service";
import { CatalogItemController } from "../src/modules/catalog/application/item/catalog-item.controller";
import { PluginController } from "../src/modules/catalog/application/plugin/plugin.controller";
import { AppManifest } from "../src/modules/catalog/domain/app/app-manifest";
import type {
  AppCatalogRecord,
  AppRepository,
  UserPluginSidebarPrefRecord,
} from "../src/modules/catalog/domain/app/app.repository";
import type { AppInstallation } from "../src/modules/catalog/domain/app/app-installation";
import type { FeedSource } from "../src/modules/catalog/domain/feed-source/feed-source";
import type { FeedSourceRepository } from "../src/modules/catalog/domain/feed-source/feed-source.repository";
import type { GitConnection } from "../src/modules/catalog/domain/git-connection/git-connection";
import type { GitConnectionRepo } from "../src/modules/catalog/domain/git-connection/git-connection-repo";
import type { GitConnectionRepository } from "../src/modules/catalog/domain/git-connection/git-connection.repository";
import type {
  FetchedGitRepoAssets,
  GitHostClientPort,
} from "../src/modules/catalog/domain/git-connection/git-host.client.port";
import { CatalogItem } from "../src/modules/catalog/domain/item/catalog-item";
import type { CatalogItemRepository } from "../src/modules/catalog/domain/item/catalog-item.repository";
import type { PluginMcpServer } from "../src/modules/catalog/domain/item/plugin-mcp-server";
import type { PluginPackageRepository } from "../src/modules/catalog/domain/item/plugin-package.repository";
import type { PluginSkill, PluginSkillFile } from "../src/modules/catalog/domain/item/plugin-skill";
import type { ArtifactBlobStoragePort } from "../src/modules/catalog/domain/storage/artifact-blob-storage.port";
import type { CatalogMediaStoragePort } from "../src/modules/catalog/domain/storage/catalog-media-storage.port";

const FIXED_NOW = new Date("2026-12-30T07:00:00.000Z");

const ADMIN_PRINCIPAL: AuthPrincipal = {
  userId: "00000000-0000-4000-8000-000000000001",
  email: "admin@example.com",
  displayName: "Admin",
  role: "admin",
  permissions: ["apps.approve", "apps.publish"],
  authType: "session",
  scopes: ["mcp:read", "catalog:read", "catalog:write"],
  allowedProjectIds: null,
};

function createHarness(initialAssets: FetchedGitRepoAssets) {
  let assets = initialAssets;
  const connections = new Map<string, GitConnection>();
  const repos = new Map<string, GitConnectionRepo>();
  const feeds = new Map<string, FeedSource>();
  const items = new Map<string, CatalogItem>();
  const manifests = new Map<string, AppManifest>();
  const installations = new Map<string, AppInstallation>();
  const skills = new Map<string, PluginSkill>();
  const skillFiles = new Map<string, PluginSkillFile[]>();
  const mcpServers = new Map<string, PluginMcpServer>();
  const sidebarPrefs = new Map<string, UserPluginSidebarPrefRecord>();
  const blobs = new Map<string, Buffer>();
  const savedMedia: Array<{ url: string; mimeType: string; sizeBytes: number; buffer: Buffer }> = [];

  const mediaStorage: CatalogMediaStoragePort = {
    async saveImage({ buffer, mimeType }) {
      const ext = mimeType === "image/png" ? "png" : "jpg";
      const filename = `${crypto.randomUUID()}.${ext}`;
      const url = `/api/v1/catalog/media/${filename}`;
      savedMedia.push({ url, mimeType, sizeBytes: buffer.length, buffer });
      return { filename, url, mimeType, sizeBytes: buffer.length };
    },
    async readImage() {
      return null;
    },
  };

  const gitRepo: GitConnectionRepository = {
    async findById(id) {
      const c = connections.get(id);
      return c && !c.deletedAt ? c : null;
    },
    async listAll() {
      return [...connections.values()].filter((c) => !c.deletedAt);
    },
    async save(conn) {
      connections.set(conn.id, conn);
    },
    async listReposByConnectionId(cid) {
      return [...repos.values()].filter((r) => r.connectionId === cid);
    },
    async listAllEnabledRepos() {
      return [...repos.values()]
        .filter((r) => r.activationState === "active" && r.enabled)
        .map((repo) => ({ connection: connections.get(repo.connectionId)!, repo }))
        .filter((x) => Boolean(x.connection && !x.connection.deletedAt && x.connection.enabled));
    },
    async findRepoById(id) {
      return repos.get(id) ?? null;
    },
    async findRepoByFullName(cid, fullName) {
      const norm = fullName.toLowerCase();
      return (
        [...repos.values()].find(
          (r) => r.connectionId === cid && r.repoFullName.toLowerCase() === norm,
        ) ?? null
      );
    },
    async saveRepo(repo) {
      repos.set(repo.id, repo);
    },
    async deleteRepo(id) {
      return repos.delete(id);
    },
  };

  const feedRepo: FeedSourceRepository = {
    async findById(id) {
      return [...feeds.values()].find((f) => f.id === id && !f.deletedAt) ?? null;
    },
    async findBySlug(slug) {
      return [...feeds.values()].find((f) => f.slug === slug && !f.deletedAt) ?? null;
    },
    async listAll() {
      return [...feeds.values()].filter((f) => !f.deletedAt);
    },
    async listAllEnabled() {
      return [...feeds.values()].filter((f) => !f.deletedAt && f.enabled);
    },
    async save(src) {
      feeds.set(src.id, src);
    },
  };

  const itemRepo: CatalogItemRepository = {
    async findByCanonicalKey(key) {
      return [...items.values()].find((i) => i.canonicalKey === key && !i.deletedAt) ?? null;
    },
    async findById(id) {
      const found = items.get(id);
      return found && !found.deletedAt ? found : null;
    },
    async findIdMapByCanonicalKeys(keys) {
      const map = new Map<string, string>();
      for (const item of items.values()) {
        if (!item.deletedAt && keys.includes(item.canonicalKey)) {
          map.set(item.canonicalKey, item.id);
        }
      }
      return map;
    },
    async listAllActive() {
      return [...items.values()].filter((i) => !i.deletedAt);
    },
    async listActiveBySlug(slug) {
      const norm = slug.toLowerCase();
      return [...items.values()].filter((i) => i.slug.toLowerCase() === norm && !i.deletedAt);
    },
    async listBySourceRepoId(repoId) {
      return [...items.values()].filter((i) => i.sourceRepoId === repoId && !i.deletedAt);
    },
    async save(item) {
      items.set(item.id, item);
    },
    async replaceSkillFiles() {},
    async upsertSkillFile() {},
    async deleteSkillFile() {
      return true;
    },
    async replaceEntityRefs() {},
    async replaceBundleMembers() {},
  };

  const appRepo: AppRepository = {
    async findAppBySlug(slug) {
      const item = [...items.values()].find(
        (i) => i.itemType === "app" && i.slug === slug.toLowerCase() && !i.deletedAt,
      );
      if (!item) return null;
      const manifest = manifests.get(item.id);
      return manifest ? { item, manifest } : null;
    },
    async listAllApps() {
      const out: AppCatalogRecord[] = [];
      for (const item of items.values()) {
        if (item.itemType !== "app" || item.deletedAt) continue;
        const manifest = manifests.get(item.id);
        if (manifest) out.push({ item, manifest });
      }
      return out;
    },
    async listAppsBySourceRepoId(repoId) {
      const out: AppCatalogRecord[] = [];
      for (const item of items.values()) {
        if (item.itemType !== "app" || item.deletedAt) continue;
        const manifest = manifests.get(item.id);
        if (manifest && manifest.sourceRepoId === repoId) out.push({ item, manifest });
      }
      return out;
    },
    async saveManifest(manifest) {
      manifests.set(manifest.catalogItemId, manifest);
    },
    async listInstallationsForUser() {
      return [...installations.values()];
    },
    async listOrgInstallations() {
      return [...installations.values()].filter((i) => i.scope === "org");
    },
    async findInstallation(params) {
      return (
        [...installations.values()].find(
          (i) =>
            i.catalogItemId === params.catalogItemId &&
            i.scope === params.scope &&
            i.userId === params.userId,
        ) ?? null
      );
    },
    async saveInstallation(inst) {
      installations.set(inst.id, inst);
    },
    async deleteInstallation(params) {
      for (const [k, v] of installations) {
        if (
          v.catalogItemId === params.catalogItemId &&
          v.scope === params.scope &&
          v.userId === params.userId
        ) {
          installations.delete(k);
          return true;
        }
      }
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
      return [...sidebarPrefs.values()].filter((p) => p.userId === userId);
    },
    async upsertSidebarPrefs(userId, prefs, now) {
      for (const pref of prefs) {
        const key = `${userId}:${pref.catalogItemId}`;
        const prev = sidebarPrefs.get(key);
        sidebarPrefs.set(key, {
          userId,
          catalogItemId: pref.catalogItemId,
          hidden: pref.hidden !== undefined ? pref.hidden : (prev?.hidden ?? null),
          position: pref.position !== undefined ? pref.position : (prev?.position ?? null),
          updatedAt: now,
        });
      }
    },
    async deleteSidebarPref(userId, catalogItemId) {
      return sidebarPrefs.delete(`${userId}:${catalogItemId}`);
    },
    async deleteAllSidebarPrefs(userId) {
      for (const [k, v] of sidebarPrefs) {
        if (v.userId === userId) sidebarPrefs.delete(k);
      }
    },
  };

  const packageRepo: PluginPackageRepository = {
    async listSkillsByPluginItemId(itemId) {
      return [...skills.values()].filter((s) => s.pluginItemId === itemId);
    },
    async listSkillsByPluginItemIds() {
      return new Map();
    },
    async findSkill(itemId, slug) {
      return (
        [...skills.values()].find((s) => s.pluginItemId === itemId && s.slug === slug) ?? null
      );
    },
    async findSkillBySlug(slug) {
      return [...skills.values()].find((s) => s.slug === slug) ?? null;
    },
    async saveSkill(skill) {
      skills.set(skill.id, skill);
    },
    async deleteSkill(itemId, slug) {
      for (const [k, v] of skills) {
        if (v.pluginItemId === itemId && v.slug === slug) {
          skills.delete(k);
          return true;
        }
      }
      return false;
    },
    async listSkillFiles(skillId) {
      return skillFiles.get(skillId) ?? [];
    },
    async countSkillFilesBySkillIds() {
      return new Map();
    },
    async findSkillFile() {
      return null;
    },
    async replaceSkillFiles(skillId, files, now) {
      skillFiles.set(
        skillId,
        files.map((f) => ({ id: crypto.randomUUID(), pluginSkillId: skillId, ...f, updatedAt: now })),
      );
    },
    async upsertSkillFile() {},
    async deleteSkillFile() {
      return false;
    },
    async listMcpServersByPluginItemId(itemId) {
      return [...mcpServers.values()].filter((m) => m.pluginItemId === itemId);
    },
    async listMcpServersByPluginItemIds() {
      return new Map();
    },
    async findMcpServer(itemId, key) {
      return (
        [...mcpServers.values()].find(
          (m) => m.pluginItemId === itemId && m.serverKey === key,
        ) ?? null
      );
    },
    async saveMcpServer(srv) {
      mcpServers.set(srv.id, srv);
    },
    async deleteMcpServer(itemId, key) {
      for (const [k, v] of mcpServers) {
        if (v.pluginItemId === itemId && v.serverKey === key) {
          mcpServers.delete(k);
          return true;
        }
      }
      return false;
    },
  };

  const blobStorage: ArtifactBlobStoragePort = {
    async putBlob(buf) {
      const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
      blobs.set(sha256, buf);
      return { sha256, sizeBytes: buf.length };
    },
    async getBlob(sha256) {
      return blobs.get(sha256) ?? null;
    },
    async hasBlob(sha256) {
      return blobs.has(sha256);
    },
  };

  const gitHost: GitHostClientPort = {
    async verifyConnection() {
      return { ok: true, account: "@tester", apiHint: "GITHUB" };
    },
    async listRepositories() {
      return { items: [], hasMore: false };
    },
    async scanRepositoryCandidates() {
      return {
        scannedCount: 3,
        candidates: [
          {
            repo: {
              repoFullName: "acme/design-workspace",
              cloneUrl: "https://github.com/acme/design-workspace.git",
              webUrl: "https://github.com/acme/design-workspace",
              defaultBranch: "main",
              isPrivate: true,
              description: "디자인 워크스페이스",
              updatedAt: FIXED_NOW.toISOString(),
            },
            detectedManifests: [{ kind: "plugin", path: ".cowork-plugin/plugin.json" }],
          },
        ],
      };
    },
    async checkLatestCommit() {
      return { unchanged: false, commitSha: assets.commitSha, etag: "etag-1" };
    },
    async fetchRepositoryAssets() {
      return assets;
    },
    async fetchPublicRepositoryAssets() {
      return assets;
    },
  };

  const tx: TxManager = {
    current: () => ({}) as never,
    inReadTx: (fn) => fn(),
    inWriteTx: (fn) => fn(),
  };
  const clock: Clock = { now: () => FIXED_NOW };
  const audit: AuditFacade = { record: async () => {} };

  const service = new PluginSyncService(
    gitRepo,
    feedRepo,
    itemRepo,
    appRepo,
    packageRepo,
    blobStorage,
    gitHost,
    audit,
    tx,
    clock,
    mediaStorage,
  );

  return {
    service,
    items,
    manifests,
    repos,
    skills,
    mcpServers,
    savedMedia,
    setAssets(next: FetchedGitRepoAssets) {
      assets = next;
    },
  };
}

describe("ADR-0021 Git 소스 동기화 · 슬러그 인계 · 재승인 · 410 폐지", () => {
  it("후보 스캔 → 수동 활성화 → 기존 수동 슬러그(design-workspace) 무중단 인계 및 보안 경로 변경 재승인 대기", async () => {
    process.env.COWORK_ENCRYPTION_KEY = "test-key-for-adr-0021-encryption-32";

    const h = createHarness({
      commitSha: "sha-001",
      skills: [
        {
          slug: "design-review",
          sourcePath: ".agents/skills/design-review/SKILL.md",
          rawSkillMd: "# Design Review",
          files: [],
        },
      ],
      guides: [],
      apps: [],
      ontologyFiles: [],
      pluginJsonFiles: [
        {
          path: ".cowork-plugin/plugin.json",
          content: JSON.stringify({
            slug: "design-workspace",
            title: "디자인 워크스페이스 v2",
            description: "Git 동기화 버전",
            logo: "./assets/logo.svg",
            app: {
              launchUrl: "https://design.example.com/app",
              mcpUrl: "https://design.example.com/mcp",
              authMode: "oauth",
              requestedScopes: ["identity:read"],
            },
          }),
        },
      ],
      logoFiles: [
        {
          path: "assets/logo.svg",
          mimeType: "image/svg+xml",
          buffer: Buffer.from(
            '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="12" fill="#14161B"/></svg>',
            "utf8",
          ),
        },
      ],
    });

    // 기존 운영 수동 등록 행 (source_repo_id = null, oauth_client_id 보유)
    const legacyItem = CatalogItem.create({
      id: "11111111-1111-4111-8111-111111111111",
      itemType: "app",
      slug: "design-workspace",
      title: "기존 디자인",
      description: "기존 수동 등록",
      visibility: "org_private",
      origin: "local",
      feedSourceId: null,
      sourceRepoId: null,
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
      contentBody: null,
      actorId: ADMIN_PRINCIPAL.userId,
      now: FIXED_NOW,
    });
    const legacyManifest = AppManifest.create({
      catalogItemId: legacyItem.id,
      launchUrl: "https://design.example.com/app",
      mcpUrl: "https://design.example.com/mcp",
      authMode: "oauth",
      oauthClientId: "oauth_legacy_keep_me",
      requestedScopes: ["identity:read"],
      approvalStatus: "approved",
      now: FIXED_NOW,
    });
    h.items.set(legacyItem.id, legacyItem);
    h.manifests.set(legacyItem.id, legacyManifest);

    // 1. 연결 생성 & 후보 스캔
    const created = await h.service.createConnection(ADMIN_PRINCIPAL, {
      name: "사내 GitHub",
      provider: "github",
      authMethod: "pat",
      token: "ghp_dummy_token_for_unit_test",
      allowPrivateNetwork: false,
      pollIntervalSeconds: 300,
      enabled: true,
    });
    expect(created.webhookSecret.startsWith("cw_wh_")).toBe(true);

    const scan = await h.service.scanConnectionCandidates(ADMIN_PRINCIPAL, created.connection.id);
    expect(scan.candidateCount).toBe(1);
    const candidate = scan.repos[0]!;
    expect(candidate.activationState).toBe("candidate");

    // 2. 수동 활성화 -> 즉시 동기화 + 슬러그 무중단 인계 확인
    const activated = await h.service.updateRepo(
      ADMIN_PRINCIPAL,
      created.connection.id,
      candidate.id,
      { activationState: "active" },
    );
    expect(activated.activationState).toBe("active");
    expect(activated.lastSyncedCommit).toBe("sha-001");

    // 기존 catalog_items.id 및 oauth_client_id가 그대로 보존된다
    expect(h.items.size).toBe(1);
    const handedOver = h.items.get(legacyItem.id)!;
    expect(handedOver.title).toBe("디자인 워크스페이스 v2");
    expect(handedOver.sourceRepoId).toBe(candidate.id);
    expect(handedOver.sourceCommitSha).toBe("sha-001");
    expect(handedOver.iconUrl).toMatch(/^\/api\/v1\/catalog\/media\/.+\.png$/);
    expect(h.savedMedia).toHaveLength(1);
    expect(h.savedMedia[0]?.mimeType).toBe("image/png");
    expect(h.savedMedia[0]?.buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    expect(h.manifests.get(legacyItem.id)?.oauthClientId).toBe("oauth_legacy_keep_me");
    expect(h.manifests.get(legacyItem.id)?.approvalStatus).toBe("approved");

    // 3. 동일 SVG로 다시 동기화하면 SHA-256 중복 방지로 미디어 파일을 재생성하지 않는다
    await h.service.syncRepository(created.connection.id, candidate.id, ADMIN_PRINCIPAL.userId);
    expect(h.savedMedia).toHaveLength(1);

    // 4. launchUrl 경로만 변경 -> pending_reapproval 격리, 라이브 URL 유지
    h.setAssets({
      commitSha: "sha-002",
      skills: [],
      guides: [],
      apps: [],
      ontologyFiles: [],
      pluginJsonFiles: [
        {
          path: ".cowork-plugin/plugin.json",
          content: JSON.stringify({
            slug: "design-workspace",
            title: "디자인 워크스페이스 v3",
            description: "경로 변경 테스트",
            launchUrl: "https://design.example.com/v2/app",
            mcpUrl: "https://design.example.com/mcp",
            authMode: "oauth",
            requestedScopes: ["identity:read"],
          }),
        },
      ],
    });
    const sync2 = await h.service.syncRepository(
      created.connection.id,
      candidate.id,
      ADMIN_PRINCIPAL.userId,
    );
    expect(sync2.summary.appsPendingReapproval).toBe(1);
    const liveManifest = h.manifests.get(legacyItem.id)!;
    expect(liveManifest.approvalStatus).toBe("pending_reapproval");
    expect(liveManifest.launchUrl).toBe("https://design.example.com/app");
    expect(liveManifest.pendingManifestJson?.launchUrl).toBe("https://design.example.com/v2/app");

    // 4. 파일이 사라져도 기존 설치/OAuth는 삭제하지 않고 sourceDisconnected 경고만 표시
    h.setAssets({
      commitSha: "sha-003",
      skills: [],
      guides: [],
      apps: [],
      ontologyFiles: [],
      pluginJsonFiles: [],
    });
    await h.service.syncRepository(created.connection.id, candidate.id, ADMIN_PRINCIPAL.userId);
    expect(h.manifests.get(legacyItem.id)?.sourceDisconnected).toBe(true);
    expect(h.manifests.get(legacyItem.id)?.oauthClientId).toBe("oauth_legacy_keep_me");
  });

  it("동일 슬러그 충돌 행이 2건 이상이면 덮어쓰지 않고 진단 경고를 기록한다", async () => {
    process.env.COWORK_ENCRYPTION_KEY = "test-key-for-adr-0021-encryption-32";

    const h = createHarness({
      commitSha: "sha-conflict",
      skills: [{ slug: "haekii-dev", sourcePath: "skills/haekii-dev/SKILL.md", rawSkillMd: "# New", files: [] }],
      guides: [],
      apps: [],
      ontologyFiles: [],
      pluginJsonFiles: [
        { path: ".cowork-plugin/plugin.json", content: JSON.stringify({ slug: "haekii-dev", title: "Haekii Dev" }) },
      ],
    });

    for (const [id, itemType] of [
      ["22222222-2222-4222-8222-222222222221", "skill"],
      ["22222222-2222-4222-8222-222222222222", "guide"],
    ] as const) {
      h.items.set(
        id,
        CatalogItem.create({
          id,
          itemType,
          slug: "haekii-dev",
          title: `Existing ${itemType}`,
          description: "충돌 테스트",
          visibility: "org_private",
          origin: "local",
          feedSourceId: null,
          sourceRepoId: null,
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
          contentBody: null,
          actorId: ADMIN_PRINCIPAL.userId,
          now: FIXED_NOW,
        }),
      );
    }

    const created = await h.service.createConnection(ADMIN_PRINCIPAL, {
      name: "충돌 테스트",
      provider: "github",
      authMethod: "pat",
      token: "ghp_dummy_token_for_unit_test",
      allowPrivateNetwork: false,
      pollIntervalSeconds: 300,
      enabled: true,
    });
    const repo = await h.service.addOrActivateRepo(ADMIN_PRINCIPAL, created.connection.id, {
      repoFullName: "acme/haekii-dev",
      cloneUrl: "https://github.com/acme/haekii-dev.git",
      defaultBranch: "main",
      isPrivate: true,
      activationState: "active",
      syncImmediately: false,
    });

    const result = await h.service.syncRepository(
      created.connection.id,
      repo.id,
      ADMIN_PRINCIPAL.userId,
    );
    expect(result.diagnostics.some((d) => d.code === "SLUG_HANDOVER_CONFLICT")).toBe(true);
    expect(h.items.get("22222222-2222-4222-8222-222222222221")?.title).toBe("Existing skill");
    expect(h.items.get("22222222-2222-4222-8222-222222222222")?.title).toBe("Existing guide");
  });

  it("폐지된 웹 수동 쓰기 컨트롤러 엔드포인트는 모두 410 Gone (PLUGIN_SOURCE_GIT_ONLY)을 반환한다", () => {
    const appCtrl = new AppController(null as never);
    const pluginCtrl = new PluginController(null as never, null as never);
    const itemCtrl = new CatalogItemController(null as never);
    const deliveryCtrl = new ContextDeliveryController(null as never);

    const calls = [
      () => appCtrl.register(ADMIN_PRINCIPAL, {} as never),
      () => appCtrl.update(ADMIN_PRINCIPAL, "demo", {} as never),
      () => pluginCtrl.update(ADMIN_PRINCIPAL, "demo", {} as never),
      () => pluginCtrl.upsertSkillFile(ADMIN_PRINCIPAL, "demo", {} as never),
      () => pluginCtrl.deleteSkillFile(ADMIN_PRINCIPAL, "demo", {} as never),
      () => itemCtrl.create(ADMIN_PRINCIPAL, {} as never),
      () => itemCtrl.update(ADMIN_PRINCIPAL, "skill", "demo", {} as never),
      () => deliveryCtrl.publishRevision(ADMIN_PRINCIPAL, "skill", "demo", {} as never),
    ];

    for (const fn of calls) {
      let caught: unknown;
      try {
        fn();
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(BusinessException);
      expect((caught as BusinessException).errorCode.code).toBe(
        CatalogErrorCode.PLUGIN_SOURCE_GIT_ONLY.code,
      );
      expect((caught as BusinessException).errorCode.httpStatus).toBe(410);
    }
  });

  it("pending_reapproval 중 라이브 catalog_items · plugin_mcp_servers를 덮어쓰지 않고, pollDueSources는 head.etag를 보존한다", async () => {
    process.env.COWORK_ENCRYPTION_KEY = "test-key-for-adr-0021-encryption-32";
    const h = createHarness({
      commitSha: "sha-live-1",
      skills: [{ slug: "safe-skill", sourcePath: "skills/safe-skill/SKILL.md", rawSkillMd: "# v1", files: [] }],
      guides: [],
      apps: [],
      ontologyFiles: [],
      pluginJsonFiles: [
        {
          path: ".cowork-plugin/plugin.json",
          content: JSON.stringify({
            slug: "mcp-app",
            title: "기존 MCP 앱",
            description: "라이브 상태",
            launchUrl: "https://mcp-app.example.com/app",
            mcpUrl: "https://mcp-app.example.com/mcp",
            authMode: "oauth",
            requestedScopes: ["identity:read"],
          }),
        },
      ],
    });

    const created = await h.service.createConnection(ADMIN_PRINCIPAL, {
      name: "보안 격리 테스트",
      provider: "github",
      authMethod: "pat",
      token: "ghp_dummy_token_for_unit_test",
      allowPrivateNetwork: false,
      pollIntervalSeconds: 300,
      enabled: true,
    });
    const repo = await h.service.addOrActivateRepo(ADMIN_PRINCIPAL, created.connection.id, {
      repoFullName: "acme/mcp-app",
      cloneUrl: "https://github.com/acme/mcp-app.git",
      defaultBranch: "main",
      isPrivate: true,
      activationState: "active",
      syncImmediately: true,
    });

    const liveItem = [...h.items.values()][0]!;
    const liveServerBefore = [...h.mcpServers.values()][0]!;
    expect(liveServerBefore.mcpUrl).toBe("https://mcp-app.example.com/mcp");

    // mcpUrl 경로 변경 + 제목 변경 -> pending_reapproval 격리
    h.setAssets({
      commitSha: "sha-escalated-2",
      skills: [{ slug: "safe-skill", sourcePath: "skills/safe-skill/SKILL.md", rawSkillMd: "# v2", files: [] }],
      guides: [],
      apps: [],
      ontologyFiles: [],
      pluginJsonFiles: [
        {
          path: ".cowork-plugin/plugin.json",
          content: JSON.stringify({
            slug: "mcp-app",
            title: "미승인 새 제목",
            description: "미승인 설명",
            launchUrl: "https://mcp-app.example.com/app",
            mcpUrl: "https://mcp-app.example.com/v2/mcp",
            authMode: "oauth",
            requestedScopes: ["identity:read"],
          }),
        },
      ],
    });
    const sync2 = await h.service.syncRepository(
      created.connection.id,
      repo.id,
      ADMIN_PRINCIPAL.userId,
      { etag: "etag-sha-2" },
    );
    expect(sync2.summary.appsPendingReapproval).toBe(1);
    expect(h.items.get(liveItem.id)?.title).toBe("기존 MCP 앱");
    expect(h.items.get(liveItem.id)?.spec.url).toBe("https://mcp-app.example.com/mcp");
    expect([...h.mcpServers.values()][0]?.mcpUrl).toBe("https://mcp-app.example.com/mcp");
    expect(h.manifests.get(liveItem.id)?.pendingManifestJson?.mcpUrl).toBe(
      "https://mcp-app.example.com/v2/mcp",
    );
    expect(h.repos.get(repo.id)?.lastEtag).toBe("etag-sha-2");
    // 안전한 스킬 변경은 정상 반영
    expect([...h.skills.values()][0]?.contentBody).toBe("# v2");

    // Base URL 변경 시 새 토큰 없으면 GIT_BASE_URL_TOKEN_REQUIRED
    let baseUrlErr: unknown;
    try {
      await h.service.updateConnection(ADMIN_PRINCIPAL, created.connection.id, {
        baseUrl: "https://github.enterprise.example.com",
      });
    } catch (err) {
      baseUrlErr = err;
    }
    expect(baseUrlErr).toBeInstanceOf(BusinessException);
    expect((baseUrlErr as BusinessException).errorCode.code).toBe(
      CatalogErrorCode.GIT_BASE_URL_TOKEN_REQUIRED.code,
    );

    // 웹훅 서명 실패/성공 검증
    const payload = {
      ref: "refs/heads/main",
      after: "sha-escalated-2",
      repository: { full_name: "acme/mcp-app" },
    };
    const rawBody = JSON.stringify(payload);
    let sigErr: unknown;
    try {
      await h.service.handleWebhook({
        connectionId: created.connection.id,
        headers: { "x-hub-signature-256": "sha256=invalid" },
        rawBody,
        payload,
      });
    } catch (err) {
      sigErr = err;
    }
    expect(sigErr).toBeInstanceOf(BusinessException);
    expect((sigErr as BusinessException).errorCode.code).toBe(
      CatalogErrorCode.GIT_WEBHOOK_INVALID_SIGNATURE.code,
    );

    const validSig = `sha256=${crypto
      .createHmac("sha256", created.webhookSecret)
      .update(rawBody, "utf8")
      .digest("hex")}`;
    const hookRes = await h.service.handleWebhook({
      connectionId: created.connection.id,
      headers: { "x-hub-signature-256": validSig },
      rawBody,
      payload,
    });
    expect(hookRes.accepted).toBe(true);
    expect(hookRes.synced).toBe(true);

    // GET /api/v1/builder/sources 권한: apps.approve 단독 보유자도 조회 허용, 일반 멤버는 403
    const ctrl = new BuilderSourcesController(h.service);
    const approveOnly: AuthPrincipal = {
      ...ADMIN_PRINCIPAL,
      role: "member",
      permissions: ["apps.approve"],
    };
    const listRes = await ctrl.list(approveOnly);
    expect(listRes.connections).toHaveLength(1);
    let forbidErr: unknown;
    try {
      ctrl.list({ ...ADMIN_PRINCIPAL, role: "member", permissions: ["apps.use"] });
    } catch (err) {
      forbidErr = err;
    }
    expect(forbidErr).toBeInstanceOf(BusinessException);
    expect((forbidErr as BusinessException).errorCode.code).toBe(CommonErrorCode.FORBIDDEN.code);
  });

  it("공개 소스(repo · index)는 .cowork-plugin/*만 인식하고, 없는 저장소는 NO_COWORK_PLUGIN_MANIFEST를 반환한다", async () => {
    const h = createHarness({
      commitSha: "pub-sha-1",
      skills: [{ slug: "public-helper", sourcePath: "skills/public-helper/SKILL.md", rawSkillMd: "# Hi", files: [] }],
      guides: [],
      apps: [],
      ontologyFiles: [],
      pluginJsonFiles: [
        {
          path: ".cowork-plugin/plugin.json",
          content: JSON.stringify({
            slug: "public-helper",
            title: "Public Helper",
            description: "공개 도우미",
          }),
        },
      ],
      marketplaceJson: {
        path: ".cowork-plugin/marketplace.json",
        content: JSON.stringify({
          plugins: [
            {
              slug: "sample-public",
              title: "샘플 공개 플러그인",
              repoUrl: "https://github.com/example/sample-public",
              category: "dev",
            },
          ],
        }),
      },
    });

    const idxSrc = await h.service.createPublicSource(ADMIN_PRINCIPAL, {
      repoUrl: "https://github.com/example/public-index",
      sourceKind: "index",
      gitRef: "main",
      pollIntervalSeconds: 300,
      enabled: true,
    });
    expect(idxSrc.syncResult?.sourceKind).toBe("index");
    expect(idxSrc.source.subscribedEntries).toHaveLength(1);
    expect(idxSrc.source.subscribedEntries[0]?.slug).toBe("sample-public");

    // 단일 repo 소스는 .cowork-plugin/marketplace.json이 없을 때 .cowork-plugin/plugin.json을 읽는다
    h.setAssets({
      commitSha: "pub-sha-2",
      skills: [{ slug: "public-helper", sourcePath: "skills/public-helper/SKILL.md", rawSkillMd: "# Hi", files: [] }],
      guides: [],
      apps: [],
      ontologyFiles: [],
      pluginJsonFiles: [
        {
          path: ".cowork-plugin/plugin.json",
          content: JSON.stringify({
            slug: "public-helper",
            title: "Public Helper",
            description: "공개 도우미",
          }),
        },
      ],
    });
    const repoSrc = await h.service.createPublicSource(ADMIN_PRINCIPAL, {
      repoUrl: "https://github.com/example/public-helper",
      sourceKind: "repo",
      gitRef: "main",
      pollIntervalSeconds: 300,
      enabled: true,
    });
    expect(repoSrc.syncResult?.importedCount).toBe(1);

    // .cowork-plugin/* 없는 공개 저장소는 0건 + NO_COWORK_PLUGIN_MANIFEST 진단
    h.setAssets({
      commitSha: "pub-sha-3",
      skills: [{ slug: "bare", sourcePath: "skills/bare/SKILL.md", rawSkillMd: "# Bare", files: [] }],
      guides: [],
      apps: [],
      ontologyFiles: [],
    });
    const emptySrc = await h.service.createPublicSource(ADMIN_PRINCIPAL, {
      repoUrl: "https://github.com/example/no-cowork-manifest",
      sourceKind: "repo",
      gitRef: "main",
      pollIntervalSeconds: 300,
      enabled: true,
    });
    expect(emptySrc.syncResult?.importedCount).toBe(0);
    expect(
      emptySrc.syncResult?.diagnostics.some((d) => d.code === "NO_COWORK_PLUGIN_MANIFEST"),
    ).toBe(true);
  });
});
