import crypto from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { scanSecretsInText } from "../../../../shared/domain/secret-scanner";
import { BusinessException } from "../../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../../shared/error/error-code";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { AUDIT_FACADE_TOKEN, type AuditFacade } from "../../../audit";
import {
  IDENTITY_FACADE_TOKEN,
  type AuthPrincipal,
  type IdentityFacade,
  type ProvisionedOAuthClient,
  type UserSummary,
} from "../../../identity";
import type {
  CatalogItemType,
  CatalogSkillFileDetail,
  PluginCapability,
  PluginConnectedAgentSummary,
  PluginCreatorSummary,
  PluginInstallStatus,
  PluginMcpServerSummary,
  PluginMcpToolsCacheSnapshot,
  PluginSkillDetail,
  PluginSkillSummary,
  ResolvedPluginInfo,
} from "../../catalog.facade";
import { PLUGIN_AGENT_REGISTRY_TOKEN } from "../../catalog.facade";
import { AppInstallation } from "../../domain/app/app-installation";
import type { AppCapability, AppManifest } from "../../domain/app/app-manifest";
import { APP_REPOSITORY_TOKEN, type AppRepository } from "../../domain/app/app.repository";
import { normalizeAndValidateRelPath } from "../../domain/delivery/context-delivery.policy";
import type { CatalogItem } from "../../domain/item/catalog-item";
import {
  CATALOG_ITEM_REPOSITORY_TOKEN,
  type CatalogItemRepository,
  type SkillFileInput,
} from "../../domain/item/catalog-item.repository";
import { PluginMcpServer } from "../../domain/item/plugin-mcp-server";
import {
  PLUGIN_PACKAGE_REPOSITORY_TOKEN,
  type PluginPackageRepository,
} from "../../domain/item/plugin-package.repository";
import { PluginSkill } from "../../domain/item/plugin-skill";
import {
  REMOTE_MCP_INSPECTOR_TOKEN,
  type RemoteMcpInspectorPort,
} from "../../domain/item/remote-mcp-inspector.port";
import { SkillEligibilityPolicy } from "../../domain/item/skill-eligibility.policy";
import { sha256Hex } from "../../domain/item/skill-governance.policy";
import { TokenEstimatePolicy } from "../../domain/item/token-estimate.policy";
import {
  ARTIFACT_BLOB_STORAGE_TOKEN,
  type ArtifactBlobStoragePort,
} from "../../domain/storage/artifact-blob-storage.port";
import {
  prepareSkillFilePayloads,
  type IncomingSkillFilePayload,
} from "../../domain/storage/skill-file-payload.policy";
import type { PluginAgentRegistry } from "../../plugin-agent.registry";
import { CatalogErrorCode } from "../catalog.error-code";
import {
  CATALOG_QUERY_TOKEN,
  type CatalogQuery,
  type RawSkillFileResult,
} from "../catalog.query";
import type {
  InstallPluginRequest,
  ListPluginsQuery,
  RefreshPluginMcpToolsQuery,
  UpdatePluginRequest,
  UpsertPluginSkillFileRequest,
} from "./plugin.requests";
import {
  FEED_SOURCE_REPOSITORY_TOKEN,
  type FeedSourceRepository,
} from "../../domain/feed-source/feed-source.repository";
import {
  GIT_CONNECTION_REPOSITORY_TOKEN,
  type GitConnectionRepository,
} from "../../domain/git-connection/git-connection.repository";
import type {
  InstalledPluginResultView,
  PluginAccountSummaryView,
  PluginBundleMemberView,
  PluginConnectionSummaryView,
  PluginDetailView,
  PluginListView,
  PluginSidebarDefaultView,
  PluginSidebarMutationResultView,
  PluginSkillFilesView,
  PluginSummaryView,
  RefreshPluginMcpToolsView,
} from "./plugin.views";

/**
 * 레이어 2 카탈로그(앱·MCP·스킬·가이드·번들)를 단일 '플러그인' 개념으로 조회·수정하고
 * 워크스페이스 설치(app_installations scope='org'), 스킬 파일 관리, 승인/OAuth 프로비저닝을 담당합니다.
 */
@Injectable()
export class PluginService {
  private static readonly SLUG_TYPE_PRIORITY: ReadonlyArray<CatalogItemType> = [
    "app",
    "mcp",
    "skill",
    "guide",
    "bundle",
  ];
  private static readonly SKILL_DOC_PATH = "SKILL.md";

  constructor(
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(CATALOG_ITEM_REPOSITORY_TOKEN)
    private readonly itemRepo: CatalogItemRepository,
    @Inject(APP_REPOSITORY_TOKEN)
    private readonly appRepo: AppRepository,
    @Inject(CATALOG_QUERY_TOKEN)
    private readonly catalogQuery: CatalogQuery,
    @Inject(IDENTITY_FACADE_TOKEN)
    private readonly identityFacade: IdentityFacade,
    @Inject(AUDIT_FACADE_TOKEN)
    private readonly auditFacade: AuditFacade,
    @Optional()
    @Inject(PLUGIN_AGENT_REGISTRY_TOKEN)
    private readonly pluginAgentRegistry?: PluginAgentRegistry,
    @Optional()
    @Inject(ARTIFACT_BLOB_STORAGE_TOKEN)
    private readonly blobStorage?: ArtifactBlobStoragePort,
    @Optional()
    @Inject(PLUGIN_PACKAGE_REPOSITORY_TOKEN)
    private readonly packageRepo?: PluginPackageRepository,
    @Optional()
    @Inject(REMOTE_MCP_INSPECTOR_TOKEN)
    private readonly mcpInspector?: RemoteMcpInspectorPort,
    @Optional()
    @Inject(GIT_CONNECTION_REPOSITORY_TOKEN)
    private readonly gitConnectionRepo?: GitConnectionRepository,
    @Optional()
    @Inject(FEED_SOURCE_REPOSITORY_TOKEN)
    private readonly feedSourceRepo?: FeedSourceRepository,
  ) {}

  async updateSidebarDefault(
    principal: AuthPrincipal,
    slug: string,
    body: { visible?: boolean; order?: number },
  ): Promise<PluginSidebarDefaultView> {
    const now = this.clock.now();
    const result = await this.tx.inWriteTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      const { item } = resolved;
      let install = await this.appRepo.findInstallation({
        catalogItemId: item.id,
        scope: "org",
        userId: null,
      });
      if (!install) {
        install = AppInstallation.create({
          id: crypto.randomUUID(),
          catalogItemId: item.id,
          scope: "org",
          userId: null,
          pinned: false,
          sidebarVisible: body.visible ?? true,
          sidebarOrder: body.order ?? 100,
          now,
        });
      } else {
        install.updateSidebarDefault({ visible: body.visible, order: body.order });
      }
      await this.appRepo.saveInstallation(install);
      return {
        slug: item.slug,
        teamSidebarVisible: install.sidebarVisible,
        teamSidebarOrder: install.sidebarOrder,
      };
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: result.slug,
      action: "plugin.sidebar_default_updated",
      targetType: "plugin",
      metadata: {
        visible: result.teamSidebarVisible,
        order: result.teamSidebarOrder,
      },
    });
    return result;
  }

  async reorderSidebarDefaults(
    principal: AuthPrincipal,
    items: ReadonlyArray<{ slug: string; visible: boolean; order: number }>,
  ): Promise<PluginSidebarMutationResultView> {
    const now = this.clock.now();
    const updatedCount = await this.tx.inWriteTx(async () => {
      let count = 0;
      for (const entry of items) {
        const resolved = await this.resolveItemAndManifest(entry.slug);
        if (!resolved) continue;
        let install = await this.appRepo.findInstallation({
          catalogItemId: resolved.item.id,
          scope: "org",
          userId: null,
        });
        if (!install) {
          install = AppInstallation.create({
            id: crypto.randomUUID(),
            catalogItemId: resolved.item.id,
            scope: "org",
            userId: null,
            pinned: false,
            sidebarVisible: entry.visible,
            sidebarOrder: entry.order,
            now,
          });
        } else {
          install.updateSidebarDefault({ visible: entry.visible, order: entry.order });
        }
        await this.appRepo.saveInstallation(install);
        count++;
      }
      return count;
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      action: "plugin.sidebar_default_reordered",
      targetType: "plugin",
      metadata: { updatedCount },
    });
    return { updatedCount };
  }

  async updateSidebarPrefs(
    principal: AuthPrincipal,
    items: ReadonlyArray<{ slug: string; hidden?: boolean | null; position?: number | null }>,
  ): Promise<PluginSidebarMutationResultView> {
    const now = this.clock.now();
    const updatedCount = await this.tx.inWriteTx(async () => {
      const prefs: Array<{
        catalogItemId: string;
        hidden?: boolean | null;
        position?: number | null;
      }> = [];
      for (const entry of items) {
        const resolved = await this.resolveItemAndManifest(entry.slug);
        if (!resolved) continue;
        prefs.push({
          catalogItemId: resolved.item.id,
          hidden: entry.hidden,
          position: entry.position,
        });
      }
      if (prefs.length > 0) {
        await this.appRepo.upsertSidebarPrefs(principal.userId, prefs, now);
      }
      return prefs.length;
    });
    return { updatedCount };
  }

  async resetSidebarPref(principal: AuthPrincipal, slug: string): Promise<void> {
    await this.tx.inWriteTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      await this.appRepo.deleteSidebarPref(principal.userId, resolved.item.id);
    });
  }

  async resetSidebarPrefs(principal: AuthPrincipal): Promise<void> {
    await this.tx.inWriteTx(() => this.appRepo.deleteAllSidebarPrefs(principal.userId));
  }

  async listPlugins(principal: AuthPrincipal, query: ListPluginsQuery): Promise<PluginListView> {
    const userRoleIds = await this.identityFacade.listUserRoleIds(principal.userId);
    const canApprove = PluginService.canApproveApps(principal);

    const [
      items,
      appRecords,
      orgInstalls,
      favorites,
      skillFileItemIds,
      bundleMemberships,
      sidebarPrefs,
      packageData,
      sourceMetaMap,
    ] = await this.tx.inReadTx(async () => {
      const base = await Promise.all([
        this.itemRepo.listAllActive(),
        this.appRepo.listAllApps(),
        this.appRepo.listOrgInstallations(),
        this.appRepo.listFavoritesForUser(principal.userId),
        this.catalogQuery.listItemIdsWithSkillFiles(),
        this.catalogQuery.listActiveBundleMemberships(),
        this.appRepo.listSidebarPrefsForUser(principal.userId),
      ]);
      const itemIds = base[0].map((item) => item.id);
      const [pkg, srcMap] = await Promise.all([
        this.loadPackageMaps(itemIds),
        this.loadSourceMetaMap(base[0]),
      ]);
      return [...base, pkg, srcMap] as const;
    });

    const itemById = new Map<string, CatalogItem>();
    for (const item of items) {
      itemById.set(item.id, item);
    }
    const manifestByItemId = new Map<string, AppManifest>();
    for (const rec of appRecords) {
      manifestByItemId.set(rec.item.id, rec.manifest);
    }
    const orgInstallByItemId = new Map<string, AppInstallation>();
    for (const inst of orgInstalls) {
      orgInstallByItemId.set(inst.catalogItemId, inst);
    }
    const orgInstalledSet = new Set(orgInstalls.map((i) => i.catalogItemId));
    const favSet = new Set(favorites.map((f) => f.catalogItemId));
    const sidebarPrefByItemId = new Map(sidebarPrefs.map((p) => [p.catalogItemId, p]));
    const hasSkillFileSet = new Set(skillFileItemIds);
    const bundledMemberIdSet = new Set<string>();
    const memberIdsByBundleId = new Map<string, string[]>();
    for (const membership of bundleMemberships) {
      bundledMemberIdSet.add(membership.memberItemId);
      const list = memberIdsByBundleId.get(membership.bundleItemId) ?? [];
      list.push(membership.memberItemId);
      memberIdsByBundleId.set(membership.bundleItemId, list);
    }

    let pendingApprovalCount = 0;
    if (canApprove) {
      for (const rec of appRecords) {
        if (
          rec.manifest.approvalStatus === "pending_install" ||
          rec.manifest.approvalStatus === "pending_reapproval"
        ) {
          pendingApprovalCount++;
        }
      }
    }

    const accessibleEntries: Array<{ summary: PluginSummaryView; isBundledChild: boolean }> = [];
    for (const item of items) {
      const manifest = item.itemType === "app" ? (manifestByItemId.get(item.id) ?? null) : null;
      if (item.itemType === "app" && manifest) {
        if (!canApprove && !manifest.isAccessibleTo(principal.role, userRoleIds)) {
          continue;
        }
      }
      // 번들에 묶인 스킬·가이드는 최상위 목록에서 숨기되, app·mcp 독립 설치 단위는 항상 노출합니다.
      const isBundledChild =
        (item.itemType === "skill" || item.itemType === "guide") &&
        bundledMemberIdSet.has(item.id);
      const memberIds =
        item.itemType === "bundle" ? (memberIdsByBundleId.get(item.id) ?? []) : [];
      const memberCount = memberIds.length;
      const skills = PluginService.resolvePackageSkills({
        item,
        storedSkills: packageData.skillsByItemId.get(item.id) ?? [],
        fileCountBySkillId: packageData.fileCountBySkillId,
        hasSkillFiles: hasSkillFileSet.has(item.id),
        fallbackMembers: memberIds
          .map((id) => itemById.get(id))
          .filter((m): m is CatalogItem => Boolean(m))
          .map((m) => ({
            slug: m.slug,
            itemType: m.itemType,
            title: m.title,
            description: m.description,
            runtime: m.runtime,
            contentBody: m.contentBody,
            hasSkillFiles: hasSkillFileSet.has(m.id),
          })),
      });
      const mcpServers = PluginService.resolvePackageMcpServers({
        item,
        manifest,
        storedServers: packageData.mcpServersByItemId.get(item.id) ?? [],
      });
      const orgInstall = orgInstallByItemId.get(item.id) ?? null;
      const pref = sidebarPrefByItemId.get(item.id) ?? null;
      const sourceMeta = sourceMetaMap.get(item.id);
      accessibleEntries.push({
        summary: PluginService.toSummaryView(
          item,
          manifest,
          orgInstalledSet.has(item.id),
          favSet.has(item.id),
          hasSkillFileSet.has(item.id),
          memberCount,
          skills,
          mcpServers,
          {
            sourceRepoFullName: sourceMeta?.sourceRepoFullName ?? null,
            sourceWebUrl: sourceMeta?.sourceWebUrl ?? null,
            sourceBranch: sourceMeta?.sourceBranch ?? null,
            sourceConnectionId: sourceMeta?.sourceConnectionId ?? null,
            sourcePublicSlug: sourceMeta?.sourcePublicSlug ?? null,
            teamSidebarVisible: orgInstall?.sidebarVisible ?? true,
            teamSidebarOrder: orgInstall?.sidebarOrder ?? 100,
            sidebarHiddenByUser: pref?.hidden ?? null,
            sidebarPositionByUser: pref?.position ?? null,
          },
        ),
        isBundledChild,
      });
    }

    const topLevelEntries = accessibleEntries.filter((entry) => !entry.isBundledChild);
    const counts = {
      all: topLevelEntries.length,
      installed: topLevelEntries.filter((entry) => entry.summary.installed).length,
    };

    const keyword = query.q?.trim().toLowerCase() ?? "";
    // 검색어를 직접 입력한 경우에는 하위 호환을 위해 번들 소속 스킬·가이드도 함께 검색합니다.
    const candidateEntries = keyword ? accessibleEntries : topLevelEntries;
    const filtered = candidateEntries
      .map((entry) => entry.summary)
      .filter((p) => {
        if (query.tab === "installed" && !p.installed) return false;
        if (query.category !== "all" && p.category !== query.category) return false;
        if (query.capability !== "all" && !p.capabilities.includes(query.capability)) return false;
        if (query.source !== "all" && p.sourceOrigin !== query.source) return false;
        if (keyword) {
          const haystack = [p.title, p.description, p.slug, p.canonicalKey, ...p.tags]
            .join(" ")
            .toLowerCase();
          if (!haystack.includes(keyword)) return false;
        }
        return true;
      });

    const featured =
      filtered.length === 0
        ? null
        : (filtered.find((p) => p.isFeatured) ?? (query.tab === "browse" ? filtered[0]! : null));

    return {
      featured,
      items: filtered,
      pendingApprovalCount,
      counts,
    };
  }

  async getPluginDetail(
    principal: AuthPrincipal,
    slug: string,
    itemType?: CatalogItemType,
  ): Promise<PluginDetailView> {
    const userRoleIds = await this.identityFacade.listUserRoleIds(principal.userId);

    const {
      item,
      manifest,
      orgInstall,
      favorited,
      sidebarPref,
      catalogDetail,
      skillFileItemIds,
      packageData,
      sourceMeta,
    } = await this.tx.inReadTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      const [install, favorites, sidebarPrefs, detail, memberSkillFileIds, pkg, srcMap] =
        await Promise.all([
          this.appRepo.findInstallation({
            catalogItemId: resolved.item.id,
            scope: "org",
            userId: null,
          }),
          this.appRepo.listFavoritesForUser(principal.userId),
          this.appRepo.listSidebarPrefsForUser(principal.userId),
          this.catalogQuery.findDetailByCanonicalKey(resolved.item.canonicalKey),
          this.fetchSkillFileItemIdSet(resolved.item.itemType),
          this.loadPackageMaps([resolved.item.id]),
          this.loadSourceMetaMap([resolved.item]),
        ]);
      return {
        item: resolved.item,
        manifest: resolved.manifest,
        orgInstall: install,
        favorited: favorites.some((f) => f.catalogItemId === resolved.item.id),
        sidebarPref: sidebarPrefs.find((p) => p.catalogItemId === resolved.item.id) ?? null,
        catalogDetail: detail,
        skillFileItemIds: memberSkillFileIds,
        packageData: pkg,
        sourceMeta: srcMap.get(resolved.item.id) ?? null,
      };
    });

    const canApprove = PluginService.canApproveApps(principal);
    if (
      item.itemType === "app" &&
      manifest &&
      !canApprove &&
      !manifest.isAccessibleTo(principal.role, userRoleIds)
    ) {
      throw new BusinessException(CatalogErrorCode.APP_ACCESS_DENIED);
    }

    const [connectedAgents, creator] = await Promise.all([
      this.pluginAgentRegistry ? this.pluginAgentRegistry.collect(item.canonicalKey) : [],
      this.resolveCreatorSummary(item.createdBy),
    ]);

    return PluginService.toDetailView(
      item,
      manifest,
      orgInstall !== null,
      favorited,
      catalogDetail,
      connectedAgents,
      creator,
      skillFileItemIds,
      packageData,
      {
        sourceRepoFullName: sourceMeta?.sourceRepoFullName ?? null,
        sourceWebUrl: sourceMeta?.sourceWebUrl ?? null,
        sourceBranch: sourceMeta?.sourceBranch ?? null,
        sourceConnectionId: sourceMeta?.sourceConnectionId ?? null,
        sourcePublicSlug: sourceMeta?.sourcePublicSlug ?? null,
        teamSidebarVisible: orgInstall?.sidebarVisible ?? true,
        teamSidebarOrder: orgInstall?.sidebarOrder ?? 100,
        sidebarHiddenByUser: sidebarPref?.hidden ?? null,
        sidebarPositionByUser: sidebarPref?.position ?? null,
      },
    );
  }

  async updatePlugin(
    principal: AuthPrincipal,
    slug: string,
    body: UpdatePluginRequest,
  ): Promise<InstalledPluginResultView> {
    const now = this.clock.now();
    const normalizedContentBody =
      body.contentBody !== undefined ? (body.contentBody?.replace(/\r\n/g, "\n") ?? null) : undefined;
    if (normalizedContentBody) {
      PluginService.assertNoSecrets(normalizedContentBody, "contentBody");
    }

    const storedFiles =
      body.files !== undefined
        ? await this.prepareAndStoreSkillFiles(body.files, `plugin.${slug.trim().toLowerCase()}`)
        : undefined;

    const writeResult = await this.tx.inWriteTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, body.itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      const { item, manifest } = resolved;

      const nextContentBody =
        normalizedContentBody !== undefined ? normalizedContentBody : item.contentBody;
      const nextTokenEstimate =
        normalizedContentBody !== undefined
          ? normalizedContentBody?.trim()
            ? Math.max(1, Math.ceil(normalizedContentBody.length / 4))
            : null
          : undefined;

      let provisioned: ProvisionedOAuthClient | null = null;

      if (item.itemType === "app" && manifest) {
        const previousClientId = manifest.oauthClientId;
        const nextMcpUrl = body.mcpUrl !== undefined ? body.mcpUrl : manifest.mcpUrl;
        const existingFiles =
          storedFiles !== undefined
            ? storedFiles
            : ((await this.catalogQuery.findDetailByCanonicalKey(item.canonicalKey))?.files ?? []);
        const hasSkillData = Boolean(nextContentBody?.trim()) || existingFiles.length > 0;
        const nextCapabilities = PluginService.resolveNextAppCapabilities({
          requested: body.capabilities,
          existing: manifest.capabilities,
          mcpUrl: nextMcpUrl,
          hasSkillData,
        });

        manifest.update(
          {
            launchUrl: body.launchUrl,
            adminUrl: body.adminUrl,
            mcpUrl: body.mcpUrl,
            allowedOrigins: body.allowedOrigins,
            authMode: body.authMode,
            capabilities: nextCapabilities,
            requestedScopes: body.requestedScopes,
            browserPermissions: body.browserPermissions,
            allowedGroupIds: body.allowedRoleIds,
          },
          now,
        );

        item.update(
          {
            title: body.title,
            description: body.description,
            visibility: body.visibility,
            version: body.version,
            iconUrl: body.iconUrl,
            homepageUrl: body.homepageUrl,
            screenshots: body.screenshots,
            tags: body.tags,
            contentBody: normalizedContentBody,
            contextTokenEstimate: nextTokenEstimate,
            spec: {
              ...item.spec,
              launchUrl: manifest.launchUrl,
              adminUrl: manifest.adminUrl,
              mcpUrl: manifest.mcpUrl,
              authMode: manifest.authMode,
              capabilities: [...manifest.capabilities],
              ...(body.redirectUris !== undefined ? { redirectUris: body.redirectUris } : {}),
            },
          },
          principal.userId,
          now,
        );

        if (manifest.authMode === "oauth") {
          const redirectUris =
            body.redirectUris ??
            (Array.isArray(item.spec.redirectUris)
              ? item.spec.redirectUris.filter((u): u is string => typeof u === "string")
              : []);
          if (!manifest.oauthClientId) {
            provisioned = await this.identityFacade.provisionOAuthClient({
              appSlug: item.slug,
              name: item.title,
              redirectUris,
              allowedOrigins: manifest.allowedOrigins,
              allowedScopes: manifest.requestedScopes,
            });
            manifest.bindOAuthClient(provisioned.clientId, now);
          } else {
            await this.identityFacade.syncOAuthClient({
              clientId: manifest.oauthClientId,
              name: item.title,
              redirectUris,
              allowedOrigins: manifest.allowedOrigins,
              allowedScopes: manifest.requestedScopes,
              isActive: true,
            });
          }
        } else if (previousClientId) {
          await this.identityFacade.syncOAuthClient({
            clientId: previousClientId,
            name: item.title,
            redirectUris: [],
            allowedOrigins: [],
            allowedScopes: [],
            isActive: false,
          });
        }

        await this.itemRepo.save(item);
        await this.appRepo.saveManifest(manifest);
      } else {
        const nextSpec =
          body.mcpUrl !== undefined && item.itemType === "mcp"
            ? { ...item.spec, url: body.mcpUrl }
            : undefined;
        item.update(
          {
            title: body.title,
            description: body.description,
            visibility: body.visibility,
            version: body.version,
            iconUrl: body.iconUrl,
            homepageUrl: body.homepageUrl,
            screenshots: body.screenshots,
            tags: body.tags,
            contentBody: normalizedContentBody,
            contextTokenEstimate: nextTokenEstimate,
            spec: nextSpec,
          },
          principal.userId,
          now,
        );
        await this.itemRepo.save(item);
      }

      if (storedFiles !== undefined) {
        await this.itemRepo.replaceSkillFiles(item.id, storedFiles, now);
      }

      await this.syncPackageSkillAndFiles({
        item,
        contentBody: nextContentBody,
        files: storedFiles,
        now,
      });
      await this.syncPackageMcpServer({
        item,
        manifest,
        now,
      });

      const [install, favorites, detail, skillFileItemIds, packageData] = await Promise.all([
        this.appRepo.findInstallation({
          catalogItemId: item.id,
          scope: "org",
          userId: null,
        }),
        this.appRepo.listFavoritesForUser(principal.userId),
        this.catalogQuery.findDetailByCanonicalKey(item.canonicalKey),
        this.fetchSkillFileItemIdSet(item.itemType),
        this.loadPackageMaps([item.id]),
      ]);

      return {
        item,
        manifest,
        orgInstalled: install !== null,
        favorited: favorites.some((f) => f.catalogItemId === item.id),
        detail,
        skillFileItemIds,
        packageData,
        oauthCredentials: provisioned
          ? {
              clientId: provisioned.clientId,
              clientSecret: provisioned.clientSecret,
            }
          : null,
      };
    });

    const [connectedAgents, creator] = await Promise.all([
      this.pluginAgentRegistry
        ? this.pluginAgentRegistry.collect(writeResult.item.canonicalKey)
        : [],
      this.resolveCreatorSummary(writeResult.item.createdBy),
    ]);

    const plugin = PluginService.toDetailView(
      writeResult.item,
      writeResult.manifest,
      writeResult.orgInstalled,
      writeResult.favorited,
      writeResult.detail,
      connectedAgents,
      creator,
      writeResult.skillFileItemIds,
      writeResult.packageData,
    );

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: plugin.slug,
      action: "plugin.updated",
      targetType: "plugin",
      targetId: plugin.id,
      metadata: {
        itemType: plugin.itemType,
        canonicalKey: plugin.canonicalKey,
        capabilities: plugin.capabilities,
        browserPermissions: plugin.browserPermissions,
      },
    });

    return {
      plugin,
      oauthCredentials: writeResult.oauthCredentials,
    };
  }

  async getPluginSkillFiles(
    principal: AuthPrincipal,
    slug: string,
    itemType?: CatalogItemType,
  ): Promise<PluginSkillFilesView> {
    const userRoleIds = await this.identityFacade.listUserRoleIds(principal.userId);
    const { item, manifest, detail } = await this.tx.inReadTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      const found = await this.catalogQuery.findDetailByCanonicalKey(resolved.item.canonicalKey);
      return { item: resolved.item, manifest: resolved.manifest, detail: found };
    });

    if (
      item.itemType === "app" &&
      manifest &&
      !PluginService.canApproveApps(principal) &&
      !manifest.isAccessibleTo(principal.role, userRoleIds)
    ) {
      throw new BusinessException(CatalogErrorCode.APP_ACCESS_DENIED);
    }

    return {
      slug: item.slug,
      itemType: item.itemType,
      contentBody: item.contentBody,
      files: detail?.files ?? [],
    };
  }

  async getPluginSkillFile(
    principal: AuthPrincipal,
    slug: string,
    relPath: string,
    itemType?: CatalogItemType,
  ): Promise<CatalogSkillFileDetail> {
    const normalizedPath = PluginService.normalizeSkillPath(relPath);
    const userRoleIds = await this.identityFacade.listUserRoleIds(principal.userId);

    const { item, manifest, file } = await this.tx.inReadTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      const foundFile =
        normalizedPath === PluginService.SKILL_DOC_PATH
          ? null
          : await this.catalogQuery.findSkillFile(resolved.item.slug, normalizedPath, {
              itemType: resolved.item.itemType,
            });
      return { item: resolved.item, manifest: resolved.manifest, file: foundFile };
    });

    if (
      item.itemType === "app" &&
      manifest &&
      !PluginService.canApproveApps(principal) &&
      !manifest.isAccessibleTo(principal.role, userRoleIds)
    ) {
      throw new BusinessException(CatalogErrorCode.APP_ACCESS_DENIED);
    }

    if (normalizedPath === PluginService.SKILL_DOC_PATH) {
      return PluginService.buildSkillDocFileDetail(item);
    }
    if (!file) {
      throw new BusinessException(CatalogErrorCode.SKILL_FILE_NOT_FOUND);
    }
    return file;
  }

  async getPluginSkillFileRaw(
    principal: AuthPrincipal,
    slug: string,
    relPath: string,
    itemType?: CatalogItemType,
  ): Promise<RawSkillFileResult> {
    const normalizedPath = PluginService.normalizeSkillPath(relPath);
    const userRoleIds = await this.identityFacade.listUserRoleIds(principal.userId);

    const { item, manifest, file } = await this.tx.inReadTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      const foundFile =
        normalizedPath === PluginService.SKILL_DOC_PATH
          ? null
          : await this.catalogQuery.findSkillFileRaw(resolved.item.slug, normalizedPath, {
              itemType: resolved.item.itemType,
            });
      return { item: resolved.item, manifest: resolved.manifest, file: foundFile };
    });

    if (
      item.itemType === "app" &&
      manifest &&
      !PluginService.canApproveApps(principal) &&
      !manifest.isAccessibleTo(principal.role, userRoleIds)
    ) {
      throw new BusinessException(CatalogErrorCode.APP_ACCESS_DENIED);
    }

    if (normalizedPath === PluginService.SKILL_DOC_PATH) {
      const text = item.contentBody ?? "";
      const buffer = Buffer.from(text, "utf8");
      return {
        relPath: PluginService.SKILL_DOC_PATH,
        mimeType: "text/markdown; charset=utf-8",
        sizeBytes: buffer.length,
        isBinary: false,
        contentHash: sha256Hex(text),
        buffer,
      };
    }

    if (!file) {
      throw new BusinessException(CatalogErrorCode.SKILL_FILE_NOT_FOUND);
    }
    return file;
  }

  async upsertPluginSkillFile(
    principal: AuthPrincipal,
    slug: string,
    body: UpsertPluginSkillFileRequest,
  ): Promise<CatalogSkillFileDetail> {
    const now = this.clock.now();
    const normalizedPath = PluginService.normalizeSkillPath(body.relPath);

    if (normalizedPath === PluginService.SKILL_DOC_PATH) {
      const rawText =
        typeof body.content === "string"
          ? body.content
          : Buffer.from((body.contentBase64 ?? "").replace(/\s+/g, ""), "base64").toString("utf8");
      const normalizedText = rawText.replace(/\r\n/g, "\n");
      PluginService.assertNoSecrets(normalizedText, PluginService.SKILL_DOC_PATH);

      const updatedItem = await this.tx.inWriteTx(async () => {
        const resolved = await this.resolveItemAndManifest(slug, body.itemType);
        if (!resolved) {
          throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
        }
        const { item, manifest } = resolved;
        if (item.itemType !== "app" && item.itemType !== "skill" && item.itemType !== "guide") {
          throw new BusinessException(
            CatalogErrorCode.GOVERNANCE_VIOLATION,
            "이 플러그인 유형은 SKILL.md 문서를 지원하지 않습니다.",
          );
        }

        let nextSpec: Record<string, unknown> | undefined;
        if (item.itemType === "app" && manifest) {
          const capSet = new Set<AppCapability>(manifest.capabilities);
          if (normalizedText.trim().length > 0) {
            capSet.add("skill");
          }
          manifest.update({ capabilities: Array.from(capSet) }, now);
          await this.appRepo.saveManifest(manifest);
          nextSpec = { ...item.spec, capabilities: [...manifest.capabilities] };
        }

        item.update(
          {
            contentBody: normalizedText,
            contextTokenEstimate: normalizedText.trim()
              ? Math.max(1, Math.ceil(normalizedText.length / 4))
              : null,
            ...(nextSpec ? { spec: nextSpec } : {}),
          },
          principal.userId,
          now,
        );
        await this.itemRepo.save(item);
        await this.syncPackageSkillAndFiles({
          item,
          contentBody: normalizedText,
          now,
        });
        return item;
      });

      return PluginService.buildSkillDocFileDetail(updatedItem);
    }

    // 첨부 파일 해시 검증 및 CAS 블롭 저장은 DB 트랜잭션 바깥에서 선행 처리합니다.
    const [storedFile] = await this.prepareAndStoreSkillFiles(
      [
        {
          relPath: normalizedPath,
          content: body.content,
          contentBase64: body.contentBase64,
          mimeType: body.mimeType,
          isBinary: body.isBinary,
          executable: body.executable,
        },
      ],
      `plugin.${slug.trim().toLowerCase()}`,
    );

    const savedDetail = await this.tx.inWriteTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, body.itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      const { item, manifest } = resolved;
      if (item.itemType !== "app" && item.itemType !== "skill" && item.itemType !== "guide") {
        throw new BusinessException(
          CatalogErrorCode.GOVERNANCE_VIOLATION,
          "이 플러그인 유형은 스킬 참조 파일을 지원하지 않습니다.",
        );
      }

      await this.itemRepo.upsertSkillFile(item.id, storedFile!, now);
      if (this.packageRepo) {
        const syncedSkill = await this.ensurePackageSkillForItem(item, item.contentBody ?? "", now);
        if (syncedSkill) {
          await this.packageRepo.upsertSkillFile(syncedSkill.id, storedFile!, now);
        }
      }

      if (item.itemType === "app" && manifest && !manifest.capabilities.includes("skill")) {
        const nextCaps: AppCapability[] = [...manifest.capabilities, "skill"];
        manifest.update({ capabilities: nextCaps }, now);
        item.update(
          { spec: { ...item.spec, capabilities: [...manifest.capabilities] } },
          principal.userId,
          now,
        );
        await this.appRepo.saveManifest(manifest);
        await this.itemRepo.save(item);
      }

      const found = await this.catalogQuery.findSkillFile(item.slug, normalizedPath, {
        itemType: item.itemType,
      });
      if (found) return found;

      return {
        relPath: storedFile!.relPath,
        content: storedFile!.isBinary ? null : storedFile!.content,
        contentHash: storedFile!.contentHash,
        blobSha256: storedFile!.blobSha256,
        mimeType: storedFile!.mimeType,
        sizeBytes: storedFile!.sizeBytes,
        isBinary: storedFile!.isBinary,
        executable: storedFile!.executable,
        lineCount: storedFile!.lineCount,
        downloadUrl: `/api/v1/catalog/skills/${encodeURIComponent(item.slug)}/file/raw?path=${encodeURIComponent(storedFile!.relPath)}${item.itemType === "app" ? "&itemType=app" : ""}`,
        updatedAt: now.toISOString(),
      };
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: slug.trim().toLowerCase(),
      action: "plugin.skill_file_upserted",
      targetType: "plugin",
      targetId: slug.trim().toLowerCase(),
      metadata: { relPath: normalizedPath },
    });

    return savedDetail;
  }

  async deletePluginSkillFile(
    principal: AuthPrincipal,
    slug: string,
    relPath: string,
    itemType?: CatalogItemType,
  ): Promise<void> {
    const now = this.clock.now();
    const normalizedPath = PluginService.normalizeSkillPath(relPath);

    await this.tx.inWriteTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      const { item } = resolved;

      if (normalizedPath === PluginService.SKILL_DOC_PATH) {
        item.update({ contentBody: null, contextTokenEstimate: null }, principal.userId, now);
        await this.itemRepo.save(item);
        if (this.packageRepo) {
          const existingSkill = await this.packageRepo.findSkill(item.id, item.slug);
          if (existingSkill) {
            existingSkill.update({ contentBody: "" }, now);
            await this.packageRepo.saveSkill(existingSkill);
          }
        }
        return;
      }

      const deleted = await this.itemRepo.deleteSkillFile(item.id, normalizedPath);
      if (this.packageRepo) {
        const existingSkill = await this.packageRepo.findSkill(item.id, item.slug);
        if (existingSkill) {
          await this.packageRepo.deleteSkillFile(existingSkill.id, normalizedPath);
        }
      }
      if (!deleted) {
        throw new BusinessException(CatalogErrorCode.SKILL_FILE_NOT_FOUND);
      }
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: slug.trim().toLowerCase(),
      action: "plugin.skill_file_deleted",
      targetType: "plugin",
      targetId: slug.trim().toLowerCase(),
      metadata: { relPath: normalizedPath },
    });
  }

  async installPlugin(
    principal: AuthPrincipal,
    slug: string,
    body: InstallPluginRequest,
  ): Promise<InstalledPluginResultView> {
    const now = this.clock.now();

    const result = await this.tx.inWriteTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, body.itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      const { item, manifest } = resolved;

      let provisioned: ProvisionedOAuthClient | null = null;
      // 앱이 최초 감지(pending_install) 상태이면 설치와 동시에 관리자 승인 및 OAuth 프로비저닝을 수행합니다.
      if (item.itemType === "app" && manifest && manifest.approvalStatus === "pending_install") {
        const redirectUris = Array.isArray(item.spec.redirectUris)
          ? item.spec.redirectUris.filter((u): u is string => typeof u === "string")
          : [];
        manifest.approveInstallation(now);
        item.update({ status: "verified" }, principal.userId, now);

        if (manifest.authMode === "oauth") {
          if (!manifest.oauthClientId) {
            provisioned = await this.identityFacade.provisionOAuthClient({
              appSlug: item.slug,
              name: item.title,
              redirectUris,
              allowedOrigins: manifest.allowedOrigins,
              allowedScopes: manifest.requestedScopes,
            });
            manifest.bindOAuthClient(provisioned.clientId, now);
          } else {
            await this.identityFacade.syncOAuthClient({
              clientId: manifest.oauthClientId,
              name: item.title,
              redirectUris,
              allowedOrigins: manifest.allowedOrigins,
              allowedScopes: manifest.requestedScopes,
              isActive: true,
            });
          }
        }

        await this.itemRepo.save(item);
        await this.appRepo.saveManifest(manifest);
      }

      const existingInstall = await this.appRepo.findInstallation({
        catalogItemId: item.id,
        scope: "org",
        userId: null,
      });
      if (existingInstall) {
        if (body.pinned !== undefined) {
          existingInstall.setPinned(body.pinned);
          await this.appRepo.saveInstallation(existingInstall);
        }
      } else {
        const created = AppInstallation.create({
          id: crypto.randomUUID(),
          catalogItemId: item.id,
          scope: "org",
          userId: null,
          pinned: body.pinned ?? false,
          now,
        });
        await this.appRepo.saveInstallation(created);
      }

      const [favorites, detail, skillFileItemIds, packageData] = await Promise.all([
        this.appRepo.listFavoritesForUser(principal.userId),
        this.catalogQuery.findDetailByCanonicalKey(item.canonicalKey),
        this.fetchSkillFileItemIdSet(item.itemType),
        this.loadPackageMaps([item.id]),
      ]);

      return {
        item,
        manifest,
        favorited: favorites.some((f) => f.catalogItemId === item.id),
        detail,
        skillFileItemIds,
        packageData,
        oauthCredentials: provisioned
          ? {
              clientId: provisioned.clientId,
              clientSecret: provisioned.clientSecret,
            }
          : null,
      };
    });

    const [connectedAgents, creator] = await Promise.all([
      this.pluginAgentRegistry
        ? this.pluginAgentRegistry.collect(result.item.canonicalKey)
        : [],
      this.resolveCreatorSummary(result.item.createdBy),
    ]);

    const plugin = PluginService.toDetailView(
      result.item,
      result.manifest,
      true,
      result.favorited,
      result.detail,
      connectedAgents,
      creator,
      result.skillFileItemIds,
      result.packageData,
    );

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: plugin.slug,
      action: "plugin.installed",
      targetType: "plugin",
      targetId: plugin.id,
      metadata: {
        itemType: plugin.itemType,
        canonicalKey: plugin.canonicalKey,
        pinned: body.pinned ?? false,
      },
    });

    return {
      plugin,
      oauthCredentials: result.oauthCredentials,
    };
  }

  async uninstallPlugin(
    principal: AuthPrincipal,
    slug: string,
    itemType?: CatalogItemType,
  ): Promise<void> {
    const removed = await this.tx.inWriteTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      await this.appRepo.deleteInstallation({
        catalogItemId: resolved.item.id,
        scope: "org",
        userId: null,
      });
      return resolved.item;
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: removed.slug,
      action: "plugin.uninstalled",
      targetType: "plugin",
      targetId: removed.id,
      metadata: {
        itemType: removed.itemType,
        canonicalKey: removed.canonicalKey,
      },
    });
  }

  async resolvePluginBySlug(
    slug: string,
    itemType?: CatalogItemType,
  ): Promise<ResolvedPluginInfo | null> {
    return this.tx.inReadTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, itemType);
      if (!resolved) return null;
      const [install, detail, packageData] = await Promise.all([
        this.appRepo.findInstallation({
          catalogItemId: resolved.item.id,
          scope: "org",
          userId: null,
        }),
        this.catalogQuery.findDetailByCanonicalKey(resolved.item.canonicalKey),
        this.loadPackageMaps([resolved.item.id]),
      ]);
      const installed =
        install !== null && resolved.manifest?.approvalStatus !== "pending_install";
      const mcpUrl = PluginService.resolveMcpUrl(resolved.item, resolved.manifest);
      const capabilities = PluginService.resolveCapabilities(resolved.item, resolved.manifest);
      const skillFileCount = detail?.files.length ?? 0;
      const skills = PluginService.resolvePackageSkills({
        item: resolved.item,
        storedSkills: packageData.skillsByItemId.get(resolved.item.id) ?? [],
        fileCountBySkillId: packageData.fileCountBySkillId,
        hasSkillFiles: skillFileCount > 0,
        fallbackFileCount: skillFileCount,
        fallbackMembers: (detail?.bundleMembers ?? []).map((m) => ({
          slug: m.slug,
          itemType: m.itemType,
          title: m.title,
          description: m.description,
          runtime: m.runtime,
          contentBody: null,
          hasSkillFiles: false,
        })),
      });
      const mcpServers = PluginService.resolvePackageMcpServers({
        item: resolved.item,
        manifest: resolved.manifest,
        storedServers: packageData.mcpServersByItemId.get(resolved.item.id) ?? [],
      });
      const stats = PluginService.computePackageStats(skills, mcpServers, resolved.item.slug);
      const hasSkill =
        resolved.item.itemType === "skill" ||
        resolved.item.itemType === "guide" ||
        capabilities.includes("skill") ||
        Boolean(resolved.item.contentBody?.trim()) ||
        skillFileCount > 0 ||
        skills.length > 0;
      return {
        id: resolved.item.id,
        slug: resolved.item.slug,
        itemType: resolved.item.itemType,
        canonicalKey: resolved.item.canonicalKey,
        title: resolved.item.title,
        description: resolved.item.description,
        launchUrl: resolved.manifest?.launchUrl ?? null,
        homepageUrl: resolved.item.homepageUrl ?? null,
        mcpUrl,
        mcpTransport: mcpUrl ? PluginService.resolveMcpTransport(resolved.item) : null,
        mcpHeaders: mcpUrl ? PluginService.resolveMcpHeaders(resolved.item) : undefined,
        capabilities,
        hasSkill,
        contentBody: resolved.item.contentBody,
        skillFileCount,
        skills,
        mcpServers,
        agentConnectable: stats.agentConnectable,
        installed,
      };
    });
  }

  async getPluginSkillDetail(
    principal: AuthPrincipal,
    pluginSlug: string,
    skillSlug: string,
    itemType?: CatalogItemType,
  ): Promise<PluginSkillDetail> {
    const detail = await this.findPluginSkillDetail(principal, pluginSlug, skillSlug, itemType);
    if (!detail) {
      throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND, "스킬을 찾을 수 없습니다.");
    }
    return detail;
  }

  async findPluginSkillDetail(
    principal: AuthPrincipal,
    pluginSlug: string,
    skillSlug: string,
    itemType?: CatalogItemType,
  ): Promise<PluginSkillDetail | null> {
    const normalizedSkillSlug = skillSlug.trim().toLowerCase();
    if (!normalizedSkillSlug) return null;
    const userRoleIds = await this.identityFacade.listUserRoleIds(principal.userId);

    const resolvedState = await this.tx.inReadTx(async () => {
      const resolved = await this.resolveItemAndManifest(pluginSlug, itemType);
      if (!resolved) return null;

      const storedSkill = this.packageRepo
        ? await this.packageRepo.findSkill(resolved.item.id, normalizedSkillSlug)
        : null;
      if (storedSkill) {
        const files = await this.packageRepo!.listSkillFiles(storedSkill.id);
        return {
          item: resolved.item,
          manifest: resolved.manifest,
          detail: {
            slug: storedSkill.slug,
            title: storedSkill.title,
            description: storedSkill.description,
            runtime: storedSkill.runtime,
            requires: SkillEligibilityPolicy.normalizeRequires(storedSkill.requires),
            deliveryHint: storedSkill.deliveryHint,
            descriptionTokenEstimate: storedSkill.descriptionTokenEstimate,
            bodyTokenEstimate: storedSkill.bodyTokenEstimate,
            fileCount: files.length,
            pluginSlug: resolved.item.slug,
            pluginCanonicalKey: resolved.item.canonicalKey,
            contentBody: storedSkill.contentBody,
            contentHash: storedSkill.contentHash,
            files: files.map((file) => ({
              relPath: file.relPath,
              contentHash: file.contentHash,
              blobSha256: file.blobSha256,
              mimeType: file.mimeType,
              sizeBytes: file.sizeBytes,
              isBinary: file.isBinary,
              executable: file.executable,
              lineCount: file.lineCount,
              downloadUrl: PluginService.buildNestedSkillRawUrl(
                resolved.item.slug,
                storedSkill.slug,
                file.relPath,
                resolved.item.itemType,
              ),
              updatedAt: file.updatedAt.toISOString(),
            })),
            updatedAt: storedSkill.updatedAt.toISOString(),
          } satisfies PluginSkillDetail,
        };
      }

      // 전환 기간 읽기 호환: plugin_skills 행이 없으면 단일 항목 또는 번들 구성품에서 폴백 조회합니다.
      const pluginCatalogDetail = await this.catalogQuery.findDetailByCanonicalKey(
        resolved.item.canonicalKey,
      );
      if (resolved.item.itemType === "bundle") {
        const member = pluginCatalogDetail?.bundleMembers.find(
          (m) => m.slug.toLowerCase() === normalizedSkillSlug,
        );
        if (!member) {
          return { item: resolved.item, manifest: resolved.manifest, detail: null };
        }
        const memberDetail = await this.catalogQuery.findDetailByCanonicalKey(member.canonicalKey);
        if (!memberDetail) {
          return { item: resolved.item, manifest: resolved.manifest, detail: null };
        }
        const body = memberDetail.contentBody ?? "";
        return {
          item: resolved.item,
          manifest: resolved.manifest,
          detail: {
            slug: memberDetail.slug,
            title: memberDetail.title,
            description: memberDetail.description,
            runtime: memberDetail.runtime,
            requires: SkillEligibilityPolicy.parseRequiresFromFrontmatter(
              body,
              memberDetail.runtime,
              memberDetail.slug,
            ),
            deliveryHint: memberDetail.itemType === "guide" ? "agents_routed" : "skill",
            descriptionTokenEstimate: TokenEstimatePolicy.estimateSkillDescription({
              slug: memberDetail.slug,
              title: memberDetail.title,
              description: memberDetail.description,
            }),
            bodyTokenEstimate: TokenEstimatePolicy.estimateText(body),
            fileCount: memberDetail.files.length,
            pluginSlug: resolved.item.slug,
            pluginCanonicalKey: resolved.item.canonicalKey,
            contentBody: body,
            contentHash: sha256Hex(body),
            files: memberDetail.files.map((f) => ({
              ...f,
              downloadUrl: PluginService.buildNestedSkillRawUrl(
                resolved.item.slug,
                memberDetail.slug,
                f.relPath,
                resolved.item.itemType,
              ),
            })),
            updatedAt: memberDetail.updatedAt,
          } satisfies PluginSkillDetail,
        };
      }

      const canFallbackSelf =
        resolved.item.slug === normalizedSkillSlug &&
        (resolved.item.itemType === "skill" ||
          resolved.item.itemType === "guide" ||
          Boolean(resolved.item.contentBody?.trim()) ||
          (pluginCatalogDetail?.files.length ?? 0) > 0);
      if (!canFallbackSelf) {
        return { item: resolved.item, manifest: resolved.manifest, detail: null };
      }
      const body = resolved.item.contentBody ?? "";
      const files = pluginCatalogDetail?.files ?? [];
      return {
        item: resolved.item,
        manifest: resolved.manifest,
        detail: {
          slug: resolved.item.slug,
          title: resolved.item.title,
          description: resolved.item.description,
          runtime: resolved.item.runtime,
          requires: SkillEligibilityPolicy.parseRequiresFromFrontmatter(
            body,
            resolved.item.runtime,
            resolved.item.slug,
          ),
          deliveryHint: resolved.item.itemType === "guide" ? "agents_routed" : "skill",
          descriptionTokenEstimate: TokenEstimatePolicy.estimateSkillDescription({
            slug: resolved.item.slug,
            title: resolved.item.title,
            description: resolved.item.description,
          }),
          bodyTokenEstimate: TokenEstimatePolicy.estimateText(body),
          fileCount: files.length,
          pluginSlug: resolved.item.slug,
          pluginCanonicalKey: resolved.item.canonicalKey,
          contentBody: body,
          contentHash: sha256Hex(body),
          files: files.map((f) => ({
            ...f,
            downloadUrl: PluginService.buildNestedSkillRawUrl(
              resolved.item.slug,
              resolved.item.slug,
              f.relPath,
              resolved.item.itemType,
            ),
          })),
          updatedAt: resolved.item.updatedAt.toISOString(),
        } satisfies PluginSkillDetail,
      };
    });

    if (!resolvedState) return null;
    if (
      resolvedState.item.itemType === "app" &&
      resolvedState.manifest &&
      !PluginService.canApproveApps(principal) &&
      !resolvedState.manifest.isAccessibleTo(principal.role, userRoleIds)
    ) {
      throw new BusinessException(CatalogErrorCode.APP_ACCESS_DENIED);
    }
    return resolvedState.detail;
  }

  async getPluginSkillFileBySkill(
    principal: AuthPrincipal,
    pluginSlug: string,
    skillSlug: string,
    relPath: string,
    itemType?: CatalogItemType,
  ): Promise<CatalogSkillFileDetail> {
    const file = await this.findPluginSkillFileBySkill(
      principal,
      pluginSlug,
      skillSlug,
      relPath,
      itemType,
    );
    if (!file) {
      throw new BusinessException(CatalogErrorCode.SKILL_FILE_NOT_FOUND);
    }
    return file;
  }

  async findPluginSkillFileBySkill(
    principal: AuthPrincipal,
    pluginSlug: string,
    skillSlug: string,
    relPath: string,
    itemType?: CatalogItemType,
  ): Promise<CatalogSkillFileDetail | null> {
    const normalizedPath = PluginService.normalizeSkillPath(relPath);
    const normalizedSkillSlug = skillSlug.trim().toLowerCase();
    const userRoleIds = await this.identityFacade.listUserRoleIds(principal.userId);

    const state = await this.tx.inReadTx(async () => {
      const resolved = await this.resolveItemAndManifest(pluginSlug, itemType);
      if (!resolved) return null;

      if (this.packageRepo) {
        const storedSkill = await this.packageRepo.findSkill(resolved.item.id, normalizedSkillSlug);
        if (storedSkill) {
          if (normalizedPath === PluginService.SKILL_DOC_PATH) {
            return {
              item: resolved.item,
              manifest: resolved.manifest,
              file: PluginService.buildNestedSkillDocFileDetail(
                resolved.item,
                storedSkill.slug,
                storedSkill.contentBody,
                storedSkill.updatedAt,
              ),
              blobFile: null,
            };
          }
          const storedFile = await this.packageRepo.findSkillFile(storedSkill.id, normalizedPath);
          if (!storedFile) {
            return { item: resolved.item, manifest: resolved.manifest, file: null, blobFile: null };
          }
          return {
            item: resolved.item,
            manifest: resolved.manifest,
            file: null,
            blobFile: { storedFile, skillSlug: storedSkill.slug },
          };
        }
      }

      // 폴백: 번들 멤버 또는 단일 플러그인에서 파일 조회
      const pluginDetail = await this.catalogQuery.findDetailByCanonicalKey(
        resolved.item.canonicalKey,
      );
      if (resolved.item.itemType === "bundle") {
        const member = pluginDetail?.bundleMembers.find(
          (m) => m.slug.toLowerCase() === normalizedSkillSlug,
        );
        if (!member) {
          return { item: resolved.item, manifest: resolved.manifest, file: null, blobFile: null };
        }
        if (normalizedPath === PluginService.SKILL_DOC_PATH) {
          const memberDetail = await this.catalogQuery.findDetailByCanonicalKey(member.canonicalKey);
          return {
            item: resolved.item,
            manifest: resolved.manifest,
            file: memberDetail
              ? PluginService.buildNestedSkillDocFileDetail(
                  resolved.item,
                  memberDetail.slug,
                  memberDetail.contentBody ?? "",
                  new Date(memberDetail.updatedAt),
                )
              : null,
            blobFile: null,
          };
        }
        const fallbackFile = await this.catalogQuery.findSkillFile(member.slug, normalizedPath, {
          itemType: member.itemType,
        });
        return {
          item: resolved.item,
          manifest: resolved.manifest,
          file: fallbackFile
            ? {
                ...fallbackFile,
                downloadUrl: PluginService.buildNestedSkillRawUrl(
                  resolved.item.slug,
                  member.slug,
                  fallbackFile.relPath,
                  resolved.item.itemType,
                ),
              }
            : null,
          blobFile: null,
        };
      }

      if (resolved.item.slug !== normalizedSkillSlug) {
        return { item: resolved.item, manifest: resolved.manifest, file: null, blobFile: null };
      }
      if (normalizedPath === PluginService.SKILL_DOC_PATH) {
        return {
          item: resolved.item,
          manifest: resolved.manifest,
          file: PluginService.buildNestedSkillDocFileDetail(
            resolved.item,
            resolved.item.slug,
            resolved.item.contentBody ?? "",
            resolved.item.updatedAt,
          ),
          blobFile: null,
        };
      }
      const fallbackFile = await this.catalogQuery.findSkillFile(resolved.item.slug, normalizedPath, {
        itemType: resolved.item.itemType,
      });
      return {
        item: resolved.item,
        manifest: resolved.manifest,
        file: fallbackFile
          ? {
              ...fallbackFile,
              downloadUrl: PluginService.buildNestedSkillRawUrl(
                resolved.item.slug,
                resolved.item.slug,
                fallbackFile.relPath,
                resolved.item.itemType,
              ),
            }
          : null,
        blobFile: null,
      };
    });

    if (!state) return null;
    if (
      state.item.itemType === "app" &&
      state.manifest &&
      !PluginService.canApproveApps(principal) &&
      !state.manifest.isAccessibleTo(principal.role, userRoleIds)
    ) {
      throw new BusinessException(CatalogErrorCode.APP_ACCESS_DENIED);
    }

    if (state.blobFile) {
      const { storedFile, skillSlug: resolvedSkillSlug } = state.blobFile;
      let textContent: string | null = null;
      if (!storedFile.isBinary) {
        if (storedFile.blobSha256 && this.blobStorage) {
          const loaded = await this.blobStorage.getBlob(storedFile.blobSha256);
          textContent = loaded ? loaded.toString("utf8") : storedFile.content;
        } else {
          textContent = storedFile.content;
        }
      }
      return {
        relPath: storedFile.relPath,
        content: textContent,
        contentHash: storedFile.contentHash,
        blobSha256: storedFile.blobSha256,
        mimeType: storedFile.mimeType,
        sizeBytes:
          storedFile.sizeBytes > 0
            ? storedFile.sizeBytes
            : Buffer.byteLength(textContent ?? storedFile.content, "utf8"),
        isBinary: storedFile.isBinary,
        executable: storedFile.executable,
        lineCount: storedFile.lineCount,
        downloadUrl: PluginService.buildNestedSkillRawUrl(
          state.item.slug,
          resolvedSkillSlug,
          storedFile.relPath,
          state.item.itemType,
        ),
        updatedAt: storedFile.updatedAt.toISOString(),
      };
    }

    return state.file;
  }

  async getPluginSkillFileRawBySkill(
    principal: AuthPrincipal,
    pluginSlug: string,
    skillSlug: string,
    relPath: string,
    itemType?: CatalogItemType,
  ): Promise<RawSkillFileResult> {
    const normalizedPath = PluginService.normalizeSkillPath(relPath);
    const normalizedSkillSlug = skillSlug.trim().toLowerCase();
    const userRoleIds = await this.identityFacade.listUserRoleIds(principal.userId);

    const state = await this.tx.inReadTx(async () => {
      const resolved = await this.resolveItemAndManifest(pluginSlug, itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      if (this.packageRepo) {
        const storedSkill = await this.packageRepo.findSkill(resolved.item.id, normalizedSkillSlug);
        if (storedSkill) {
          if (normalizedPath === PluginService.SKILL_DOC_PATH) {
            return {
              item: resolved.item,
              manifest: resolved.manifest,
              docText: storedSkill.contentBody,
              storedFile: null,
              fallbackRaw: null,
            };
          }
          const storedFile = await this.packageRepo.findSkillFile(storedSkill.id, normalizedPath);
          return {
            item: resolved.item,
            manifest: resolved.manifest,
            docText: null,
            storedFile,
            fallbackRaw: null,
          };
        }
      }

      const pluginDetail = await this.catalogQuery.findDetailByCanonicalKey(
        resolved.item.canonicalKey,
      );
      if (resolved.item.itemType === "bundle") {
        const member = pluginDetail?.bundleMembers.find(
          (m) => m.slug.toLowerCase() === normalizedSkillSlug,
        );
        if (!member) {
          return {
            item: resolved.item,
            manifest: resolved.manifest,
            docText: null,
            storedFile: null,
            fallbackRaw: null,
          };
        }
        if (normalizedPath === PluginService.SKILL_DOC_PATH) {
          const memberDetail = await this.catalogQuery.findDetailByCanonicalKey(member.canonicalKey);
          return {
            item: resolved.item,
            manifest: resolved.manifest,
            docText: memberDetail?.contentBody ?? "",
            storedFile: null,
            fallbackRaw: null,
          };
        }
        const fallbackRaw = await this.catalogQuery.findSkillFileRaw(member.slug, normalizedPath, {
          itemType: member.itemType,
        });
        return {
          item: resolved.item,
          manifest: resolved.manifest,
          docText: null,
          storedFile: null,
          fallbackRaw,
        };
      }

      if (resolved.item.slug !== normalizedSkillSlug) {
        return {
          item: resolved.item,
          manifest: resolved.manifest,
          docText: null,
          storedFile: null,
          fallbackRaw: null,
        };
      }
      if (normalizedPath === PluginService.SKILL_DOC_PATH) {
        return {
          item: resolved.item,
          manifest: resolved.manifest,
          docText: resolved.item.contentBody ?? "",
          storedFile: null,
          fallbackRaw: null,
        };
      }
      const fallbackRaw = await this.catalogQuery.findSkillFileRaw(
        resolved.item.slug,
        normalizedPath,
        { itemType: resolved.item.itemType },
      );
      return {
        item: resolved.item,
        manifest: resolved.manifest,
        docText: null,
        storedFile: null,
        fallbackRaw,
      };
    });

    if (
      state.item.itemType === "app" &&
      state.manifest &&
      !PluginService.canApproveApps(principal) &&
      !state.manifest.isAccessibleTo(principal.role, userRoleIds)
    ) {
      throw new BusinessException(CatalogErrorCode.APP_ACCESS_DENIED);
    }

    if (state.docText !== null) {
      const buffer = Buffer.from(state.docText, "utf8");
      return {
        relPath: PluginService.SKILL_DOC_PATH,
        mimeType: "text/markdown; charset=utf-8",
        sizeBytes: buffer.length,
        isBinary: false,
        contentHash: sha256Hex(state.docText),
        buffer,
      };
    }

    if (state.storedFile) {
      const sf = state.storedFile;
      let buffer: Buffer | null = null;
      if (sf.blobSha256 && this.blobStorage) {
        buffer = await this.blobStorage.getBlob(sf.blobSha256);
      }
      if (!buffer && (!sf.isBinary || !sf.blobSha256)) {
        buffer = Buffer.from(sf.content, "utf8");
      }
      if (!buffer) {
        throw new BusinessException(CatalogErrorCode.SKILL_FILE_NOT_FOUND);
      }
      return {
        relPath: sf.relPath,
        mimeType: sf.mimeType,
        sizeBytes: buffer.length,
        isBinary: sf.isBinary,
        contentHash: sf.contentHash,
        buffer,
      };
    }

    if (!state.fallbackRaw) {
      throw new BusinessException(CatalogErrorCode.SKILL_FILE_NOT_FOUND);
    }
    return state.fallbackRaw;
  }

  async refreshMcpTools(
    principal: AuthPrincipal,
    slug: string,
    query: RefreshPluginMcpToolsQuery,
  ): Promise<RefreshPluginMcpToolsView> {
    if (!PluginService.canRefreshMcpTools(principal)) {
      throw new BusinessException(
        CommonErrorCode.FORBIDDEN,
        "MCP 도구 캐시 새로고침은 관리자(apps.approve 또는 agents.manage) 권한이 필요합니다.",
      );
    }

    const now = this.clock.now();
    const readState = await this.tx.inReadTx(async () => {
      const resolved = await this.resolveItemAndManifest(slug, query.itemType);
      if (!resolved) {
        throw new BusinessException(CatalogErrorCode.ITEM_NOT_FOUND);
      }
      const storedServers = this.packageRepo
        ? await this.packageRepo.listMcpServersByPluginItemId(resolved.item.id)
        : [];
      let allServers = storedServers;
      if (allServers.length === 0) {
        const legacyMcp = PluginService.buildFallbackMcpServerEntity(
          resolved.item,
          resolved.manifest,
          now,
        );
        if (legacyMcp) {
          allServers = [legacyMcp];
        }
      }
      const normalizedKey = query.serverKey?.trim().toLowerCase();
      const targetServers = normalizedKey
        ? allServers.filter((s) => s.serverKey === normalizedKey)
        : allServers;
      if (normalizedKey && targetServers.length === 0) {
        throw new BusinessException(
          CatalogErrorCode.ITEM_NOT_FOUND,
          `MCP 서버('${normalizedKey}')를 찾을 수 없습니다.`,
        );
      }
      return { item: resolved.item, allServers, targetServers };
    });

    // 원격 MCP 네트워크 조회는 반드시 DB 트랜잭션 바깥에서 수행합니다.
    const warnings: Array<{ serverKey: string; reason: string }> = [];
    const updates: Array<{
      server: PluginMcpServer;
      snapshot: PluginMcpToolsCacheSnapshot;
    }> = [];

    for (const server of readState.targetServers) {
      if (!this.mcpInspector) {
        warnings.push({
          serverKey: server.serverKey,
          reason: "원격 MCP 도구 조회 어댑터가 구성되지 않았습니다.",
        });
        continue;
      }
      try {
        const inspected = await this.mcpInspector.listTools({
          mcpUrl: server.mcpUrl,
          transport: server.transport,
          headers: Object.keys(server.headers).length > 0 ? { ...server.headers } : undefined,
        });
        const cachedTools = inspected.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          tokenEstimate: TokenEstimatePolicy.estimateMcpTool({
            name: tool.name,
            description: tool.description,
            inputJsonSchema: tool.inputJsonSchema,
          }),
        }));
        const totalTokens = TokenEstimatePolicy.estimateMcpToolsTotal(cachedTools);
        updates.push({
          server,
          snapshot: {
            toolCount: cachedTools.length,
            toolsTokenEstimate: totalTokens,
            tools: cachedTools,
            syncedAt: this.clock.now(),
          },
        });
      } catch (err) {
        warnings.push({
          serverKey: server.serverKey,
          reason: err instanceof Error ? err.message : "원격 MCP 도구 조회에 실패했습니다.",
        });
      }
    }

    const latestSummaries = await this.tx.inWriteTx(async () => {
      if (this.packageRepo) {
        for (const update of updates) {
          update.server.applyToolsCache(update.snapshot, now);
          await this.packageRepo.saveMcpServer(update.server);
        }
        const persisted = await this.packageRepo.listMcpServersByPluginItemId(readState.item.id);
        return persisted.map((s) => PluginService.toPluginMcpServerSummary(s));
      }
      const updatedMap = new Map(updates.map((u) => [u.server.serverKey, u]));
      return readState.allServers.map((server) => {
        const found = updatedMap.get(server.serverKey);
        if (found) {
          server.applyToolsCache(found.snapshot, now);
        }
        return PluginService.toPluginMcpServerSummary(server);
      });
    });

    const totalToolCount = latestSummaries.reduce((sum, s) => sum + s.cachedToolCount, 0);
    const totalToolsTokenEstimate = latestSummaries.reduce(
      (sum, s) => sum + s.cachedToolsTokenEstimate,
      0,
    );

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: readState.item.slug,
      action: "plugin.mcp_tools_refreshed",
      targetType: "plugin",
      targetId: readState.item.id,
      metadata: {
        serverCount: readState.targetServers.length,
        updatedCount: updates.length,
        warningCount: warnings.length,
        totalToolCount,
        totalToolsTokenEstimate,
      },
    });

    return {
      slug: readState.item.slug,
      itemType: readState.item.itemType,
      canonicalKey: readState.item.canonicalKey,
      mcpServers: latestSummaries,
      totalToolCount,
      totalToolsTokenEstimate,
      warnings,
      refreshedAt: this.clock.now().toISOString(),
    };
  }

  async updatePluginMcpToolsCache(
    pluginItemId: string,
    serverKey: string,
    snapshot: PluginMcpToolsCacheSnapshot,
  ): Promise<PluginMcpServerSummary | null> {
    if (!this.packageRepo) return null;
    const normalizedKey = serverKey.trim().toLowerCase() || "default";
    const now = this.clock.now();

    return this.tx.inWriteTx(async () => {
      let server = await this.packageRepo!.findMcpServer(pluginItemId, normalizedKey);
      if (!server && normalizedKey === "default") {
        const item = await this.itemRepo.findById(pluginItemId);
        if (item) {
          const appRec = item.itemType === "app" ? await this.appRepo.findAppBySlug(item.slug) : null;
          server = PluginService.buildFallbackMcpServerEntity(
            item,
            appRec?.manifest ?? null,
            now,
          );
        }
      }
      if (!server) return null;
      server.applyToolsCache(snapshot, now);
      await this.packageRepo!.saveMcpServer(server);
      return PluginService.toPluginMcpServerSummary(server);
    });
  }

  private async resolveItemAndManifest(
    slug: string,
    itemType?: CatalogItemType,
  ): Promise<{ item: CatalogItem; manifest: AppManifest | null } | null> {
    const normalizedSlug = slug.trim().toLowerCase();
    if (!normalizedSlug) return null;

    if (itemType === "app") {
      const appRec = await this.appRepo.findAppBySlug(normalizedSlug);
      return appRec ? { item: appRec.item, manifest: appRec.manifest } : null;
    }

    const candidates = await this.itemRepo.listActiveBySlug(normalizedSlug);
    if (candidates.length === 0) return null;

    let chosen: CatalogItem | undefined;
    if (itemType) {
      chosen = candidates.find((c) => c.itemType === itemType);
    } else {
      for (const preferred of PluginService.SLUG_TYPE_PRIORITY) {
        chosen = candidates.find((c) => c.itemType === preferred);
        if (chosen) break;
      }
      chosen ??= candidates[0];
    }
    if (!chosen) return null;

    if (chosen.itemType === "app") {
      const appRec = await this.appRepo.findAppBySlug(normalizedSlug);
      return { item: appRec?.item ?? chosen, manifest: appRec?.manifest ?? null };
    }
    return { item: chosen, manifest: null };
  }

  private async fetchSkillFileItemIdSet(itemType: CatalogItemType): Promise<Set<string>> {
    if (itemType !== "bundle") return new Set();
    return new Set(await this.catalogQuery.listItemIdsWithSkillFiles());
  }

  private async resolveCreatorSummary(
    createdBy: string | null,
  ): Promise<PluginCreatorSummary | null> {
    if (!createdBy || typeof this.identityFacade.findUsersByIds !== "function") {
      return null;
    }
    const users = await this.identityFacade.findUsersByIds([createdBy]);
    const user = users.get(createdBy);
    return user ? PluginService.toCreatorSummary(user) : null;
  }

  private async prepareAndStoreSkillFiles(
    files: ReadonlyArray<IncomingSkillFilePayload>,
    contextLabel: string,
  ): Promise<SkillFileInput[]> {
    const prepared = prepareSkillFilePayloads(files, contextLabel);
    const storedFiles: SkillFileInput[] = [];
    for (const file of prepared) {
      let blobSha256: string | null = null;
      let content = file.isBinary ? "" : file.buffer.toString("utf8");
      if (this.blobStorage) {
        const stored = await this.blobStorage.putBlob(file.buffer);
        blobSha256 = stored.sha256;
        content = "";
      }
      storedFiles.push({
        relPath: file.relPath,
        content,
        contentHash: file.contentHash,
        blobSha256,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        isBinary: file.isBinary,
        executable: file.executable,
        lineCount: file.lineCount,
      });
    }
    return storedFiles;
  }

  private static normalizeSkillPath(rawPath: string): string {
    const trimmed = rawPath.replace(/\\/g, "/").replace(/^\/+/, "").trim();
    if (trimmed.toLowerCase() === "skill.md") {
      return PluginService.SKILL_DOC_PATH;
    }
    return normalizeAndValidateRelPath(trimmed);
  }

  private static assertNoSecrets(text: string, field: string): void {
    const findings = scanSecretsInText(text);
    if (findings.length > 0) {
      throw new BusinessException(
        CatalogErrorCode.GOVERNANCE_VIOLATION,
        findings[0]?.message ?? "실물 시크릿 패턴이 감지되었습니다.",
        findings.map((f) => ({ field, message: f.message })),
      );
    }
  }

  private static buildSkillDocFileDetail(item: CatalogItem): CatalogSkillFileDetail {
    const content = item.contentBody ?? "";
    return {
      relPath: PluginService.SKILL_DOC_PATH,
      content,
      contentHash: sha256Hex(content),
      blobSha256: null,
      mimeType: "text/markdown; charset=utf-8",
      sizeBytes: Buffer.byteLength(content, "utf8"),
      isBinary: false,
      executable: false,
      lineCount: content.length === 0 ? 0 : content.split("\n").length,
      downloadUrl: `/api/v1/plugins/${encodeURIComponent(item.slug)}/skill/file/raw?path=${encodeURIComponent(PluginService.SKILL_DOC_PATH)}&itemType=${encodeURIComponent(item.itemType)}`,
      updatedAt: item.updatedAt.toISOString(),
    };
  }

  private static resolveNextAppCapabilities(params: {
    requested?: ReadonlyArray<PluginCapability>;
    existing: ReadonlyArray<AppCapability>;
    mcpUrl: string | null;
    hasSkillData: boolean;
  }): AppCapability[] {
    if (params.requested) {
      const capSet = new Set<AppCapability>(params.requested);
      if (params.mcpUrl) capSet.add("mcp");
      return capSet.size > 0 ? Array.from(capSet) : ["ui"];
    }
    const capSet = new Set<AppCapability>(params.existing.length > 0 ? params.existing : ["ui"]);
    if (params.mcpUrl) capSet.add("mcp");
    if (params.hasSkillData) capSet.add("skill");
    return Array.from(capSet);
  }

  private static toCreatorSummary(user: UserSummary): PluginCreatorSummary {
    const emailLocal = user.email ? user.email.split("@")[0] : "";
    return {
      userId: user.id,
      displayName: user.displayName,
      email: user.email,
      handle: emailLocal ? `@${emailLocal}` : null,
      role: user.role,
      title: user.title ?? "",
      avatarMember: user.avatarMember ?? null,
      avatarStyle: user.avatarStyle ?? "3d",
      avatarBgColor: user.avatarBgColor ?? null,
      avatarUrl: user.avatarUrl ?? null,
      avatarDominantColor: user.avatarDominantColor ?? null,
      presenceStatus: user.presenceStatus ?? null,
      statusMessage: user.statusMessage ?? null,
    };
  }

  private static canApproveApps(principal: AuthPrincipal): boolean {
    return (
      principal.role === "owner" ||
      principal.role === "admin" ||
      (principal.permissions ?? []).includes("apps.approve")
    );
  }

  private static resolveCapabilities(
    item: CatalogItem,
    manifest: AppManifest | null,
  ): PluginCapability[] {
    if (item.itemType === "app") {
      return manifest ? ([...manifest.capabilities] as PluginCapability[]) : ["ui"];
    }
    if (item.itemType === "mcp") {
      return ["mcp"];
    }
    return ["skill"];
  }

  private static resolveMcpUrl(item: CatalogItem, manifest: AppManifest | null): string | null {
    if (item.itemType === "app") {
      return manifest?.mcpUrl ?? null;
    }
    if (item.itemType === "mcp" && typeof item.spec.url === "string") {
      const trimmed = item.spec.url.trim();
      return trimmed ? trimmed : null;
    }
    return null;
  }

  private static resolveMcpTransport(item: CatalogItem): "http" | "sse" {
    const raw =
      typeof item.spec.transport === "string" ? item.spec.transport.trim().toLowerCase() : "";
    return raw === "sse" ? "sse" : "http";
  }

  private static resolveMcpHeaders(item: CatalogItem): Record<string, string> | undefined {
    const raw = item.spec.headers;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      return undefined;
    }
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof value === "string" && key.trim()) {
        headers[key] = value;
      }
    }
    return Object.keys(headers).length > 0 ? headers : undefined;
  }

  private static resolveInstallState(
    item: CatalogItem,
    manifest: AppManifest | null,
    hasOrgInstall: boolean,
  ): { installed: boolean; installStatus: PluginInstallStatus } {
    if (item.itemType === "app" && manifest) {
      if (manifest.approvalStatus === "pending_install") {
        return { installed: false, installStatus: "pending_install" };
      }
      if (manifest.approvalStatus === "pending_reapproval") {
        return { installed: hasOrgInstall, installStatus: "pending_reapproval" };
      }
    }
    return hasOrgInstall
      ? { installed: true, installStatus: "installed" }
      : { installed: false, installStatus: "not_installed" };
  }

  private static resolveTokenEstimate(item: CatalogItem): number | null {
    if (item.contextTokenEstimate !== null) {
      return item.contextTokenEstimate;
    }
    if (item.contentBody && item.contentBody.length > 0) {
      return Math.max(1, Math.ceil(item.contentBody.length / 4));
    }
    return null;
  }

  private static buildConnectionSummary(
    item: CatalogItem,
    manifest: AppManifest | null,
    installed: boolean,
    installStatus: PluginInstallStatus,
  ): PluginConnectionSummaryView {
    if (item.itemType === "app") {
      const launchHostname = manifest?.launchUrl
        ? PluginService.extractHostname(manifest.launchUrl)
        : null;
      if (installStatus === "pending_install") {
        return {
          connected: false,
          label: "관리자 승인 대기 중",
          detail: launchHostname,
        };
      }
      if (installed && manifest?.authMode === "oauth") {
        return {
          connected: true,
          label: "OAuth 2.0 SSO 연결됨",
          detail: launchHostname,
        };
      }
      if (installed && manifest?.authMode === "none") {
        return {
          connected: true,
          label: "무인증 화면 연결됨",
          detail: launchHostname,
        };
      }
      if (installStatus === "pending_reapproval") {
        return {
          connected: false,
          label: "관리자 승인 대기 중",
          detail: launchHostname,
        };
      }
      return {
        connected: false,
        label: "워크스페이스에 추가되지 않음",
        detail: null,
      };
    }

    if (installed) {
      return {
        connected: true,
        label: "워크스페이스 동기화됨",
        detail:
          item.sourceOrigin === "official" ? "Haekii 공식" : (item.sourcePath ?? item.slug),
      };
    }

    return {
      connected: false,
      label: "워크스페이스에 추가되지 않음",
      detail: null,
    };
  }

  private static buildAccountSummary(
    manifest: AppManifest | null,
    connectionSummary: PluginConnectionSummaryView,
  ): PluginAccountSummaryView {
    return {
      authMode: manifest?.authMode ?? null,
      oauthClientId: manifest?.oauthClientId ?? null,
      requestedScopes: manifest ? [...manifest.requestedScopes] : [],
      connected: connectionSummary.connected && manifest?.authMode === "oauth",
      label: connectionSummary.label,
      detail: connectionSummary.detail,
    };
  }

  private static extractHostname(rawUrl: string): string {
    try {
      return new URL(rawUrl).hostname;
    } catch {
      return rawUrl;
    }
  }

  private async loadPackageMaps(itemIds: ReadonlyArray<string>): Promise<PluginPackageDataMaps> {
    if (!this.packageRepo || itemIds.length === 0) {
      return {
        skillsByItemId: new Map(),
        fileCountBySkillId: new Map(),
        mcpServersByItemId: new Map(),
      };
    }
    const [skillsByItemId, mcpServersByItemId] = await Promise.all([
      this.packageRepo.listSkillsByPluginItemIds(itemIds),
      this.packageRepo.listMcpServersByPluginItemIds(itemIds),
    ]);
    const allSkillIds: string[] = [];
    for (const list of skillsByItemId.values()) {
      for (const skill of list) {
        allSkillIds.push(skill.id);
      }
    }
    const fileCountBySkillId =
      allSkillIds.length > 0
        ? await this.packageRepo.countSkillFilesBySkillIds(allSkillIds)
        : new Map<string, number>();
    return { skillsByItemId, fileCountBySkillId, mcpServersByItemId };
  }

  private async ensurePackageSkillForItem(
    item: CatalogItem,
    contentBody: string,
    now: Date,
  ): Promise<PluginSkill | null> {
    if (!this.packageRepo) return null;
    if (item.itemType !== "app" && item.itemType !== "skill" && item.itemType !== "guide") {
      return null;
    }
    const existing = await this.packageRepo.findSkill(item.id, item.slug);
    const deliveryHint = item.itemType === "guide" ? "agents_routed" : "skill";
    if (existing) {
      existing.update(
        {
          title: item.title,
          description: item.description,
          runtime: item.runtime,
          deliveryHint,
          contentBody,
        },
        now,
      );
      await this.packageRepo.saveSkill(existing);
      return existing;
    }
    const created = PluginSkill.create({
      id: crypto.randomUUID(),
      pluginItemId: item.id,
      slug: item.slug,
      title: item.title,
      description: item.description,
      runtime: item.runtime,
      deliveryHint,
      contentBody,
      sortOrder: 0,
      now,
    });
    await this.packageRepo.saveSkill(created);
    return created;
  }

  private async syncPackageSkillAndFiles(params: {
    item: CatalogItem;
    contentBody: string | null;
    files?: ReadonlyArray<SkillFileInput>;
    now: Date;
  }): Promise<void> {
    if (!this.packageRepo) return;
    if (
      params.item.itemType !== "app" &&
      params.item.itemType !== "skill" &&
      params.item.itemType !== "guide"
    ) {
      return;
    }
    const body = params.contentBody ?? "";
    const existing = await this.packageRepo.findSkill(params.item.id, params.item.slug);
    const hasFiles = params.files !== undefined && params.files.length > 0;
    if (!existing && !body.trim() && !hasFiles) {
      return;
    }
    const skill = await this.ensurePackageSkillForItem(params.item, body, params.now);
    if (skill && params.files !== undefined) {
      await this.packageRepo.replaceSkillFiles(skill.id, params.files, params.now);
    }
  }

  private async syncPackageMcpServer(params: {
    item: CatalogItem;
    manifest: AppManifest | null;
    now: Date;
  }): Promise<void> {
    if (!this.packageRepo) return;
    const mcpUrl = PluginService.resolveMcpUrl(params.item, params.manifest);
    if (!mcpUrl || !/^https?:\/\//i.test(mcpUrl)) return;
    if (params.item.itemType === "mcp") {
      const rawTransport =
        typeof params.item.spec.transport === "string"
          ? params.item.spec.transport.trim().toLowerCase()
          : "http";
      if (rawTransport === "stdio") return;
    }
    const transport = PluginService.resolveMcpTransport(params.item);
    const headers = PluginService.resolveMcpHeaders(params.item) ?? {};
    const existing = await this.packageRepo.findMcpServer(params.item.id, "default");
    if (existing) {
      existing.updateConfig(
        { title: params.item.title, transport, mcpUrl, headers },
        params.now,
      );
      await this.packageRepo.saveMcpServer(existing);
      return;
    }
    const created = PluginMcpServer.create({
      id: crypto.randomUUID(),
      pluginItemId: params.item.id,
      serverKey: "default",
      title: params.item.title,
      transport,
      mcpUrl,
      headers,
      now: params.now,
    });
    await this.packageRepo.saveMcpServer(created);
  }

  private static canRefreshMcpTools(principal: AuthPrincipal): boolean {
    if (principal.role === "owner" || principal.role === "admin") {
      return true;
    }
    const permissions = principal.permissions ?? [];
    return permissions.includes("apps.approve") || permissions.includes("agents.manage");
  }

  private static buildNestedSkillRawUrl(
    pluginSlug: string,
    skillSlug: string,
    relPath: string,
    itemType: CatalogItemType,
  ): string {
    return `/api/v1/plugins/${encodeURIComponent(pluginSlug)}/skills/${encodeURIComponent(skillSlug)}/file/raw?path=${encodeURIComponent(relPath)}&itemType=${encodeURIComponent(itemType)}`;
  }

  private static buildNestedSkillDocFileDetail(
    pluginItem: CatalogItem,
    skillSlug: string,
    content: string,
    updatedAt: Date,
  ): CatalogSkillFileDetail {
    return {
      relPath: PluginService.SKILL_DOC_PATH,
      content,
      contentHash: sha256Hex(content),
      blobSha256: null,
      mimeType: "text/markdown; charset=utf-8",
      sizeBytes: Buffer.byteLength(content, "utf8"),
      isBinary: false,
      executable: false,
      lineCount: content.length === 0 ? 0 : content.split("\n").length,
      downloadUrl: PluginService.buildNestedSkillRawUrl(
        pluginItem.slug,
        skillSlug,
        PluginService.SKILL_DOC_PATH,
        pluginItem.itemType,
      ),
      updatedAt: updatedAt.toISOString(),
    };
  }

  private static toPluginSkillSummary(skill: PluginSkill, fileCount: number): PluginSkillSummary {
    return {
      slug: skill.slug,
      title: skill.title,
      description: skill.description,
      runtime: skill.runtime,
      requires: SkillEligibilityPolicy.normalizeRequires(skill.requires),
      deliveryHint: skill.deliveryHint,
      descriptionTokenEstimate: skill.descriptionTokenEstimate,
      bodyTokenEstimate: skill.bodyTokenEstimate,
      fileCount,
    };
  }

  private static toPluginMcpServerSummary(server: PluginMcpServer): PluginMcpServerSummary {
    return {
      serverKey: server.serverKey,
      title: server.title,
      transport: server.transport,
      mcpUrl: server.mcpUrl,
      headers: { ...server.headers },
      cachedToolCount: server.cachedToolCount,
      cachedToolsTokenEstimate: server.cachedToolsTokenEstimate,
      cachedTools: server.cachedTools.map((t) => ({ ...t })),
      toolsSyncedAt: server.toolsSyncedAt?.toISOString() ?? null,
    };
  }

  private static buildFallbackMcpServerEntity(
    item: CatalogItem,
    manifest: AppManifest | null,
    now: Date,
  ): PluginMcpServer | null {
    const mcpUrl = PluginService.resolveMcpUrl(item, manifest);
    if (!mcpUrl || !/^https?:\/\//i.test(mcpUrl)) return null;
    if (item.itemType === "mcp") {
      const rawTransport =
        typeof item.spec.transport === "string" ? item.spec.transport.trim().toLowerCase() : "http";
      if (rawTransport === "stdio") return null;
    }
    return PluginMcpServer.create({
      id: crypto.randomUUID(),
      pluginItemId: item.id,
      serverKey: "default",
      title: item.title,
      transport: PluginService.resolveMcpTransport(item),
      mcpUrl,
      headers: PluginService.resolveMcpHeaders(item) ?? {},
      now,
    });
  }

  private static resolvePackageSkills(params: {
    item: CatalogItem;
    storedSkills: ReadonlyArray<PluginSkill>;
    fileCountBySkillId: ReadonlyMap<string, number>;
    hasSkillFiles: boolean;
    fallbackFileCount?: number;
    fallbackMembers?: ReadonlyArray<{
      slug: string;
      itemType: CatalogItemType;
      title: string;
      description: string;
      runtime: CatalogItem["runtime"];
      contentBody: string | null;
      hasSkillFiles: boolean;
    }>;
  }): PluginSkillSummary[] {
    if (params.storedSkills.length > 0) {
      return params.storedSkills.map((skill) =>
        PluginService.toPluginSkillSummary(skill, params.fileCountBySkillId.get(skill.id) ?? 0),
      );
    }

    if (params.item.itemType === "bundle") {
      const members = (params.fallbackMembers ?? []).filter(
        (m) =>
          m.itemType === "skill" ||
          m.itemType === "guide" ||
          Boolean(m.contentBody?.trim()) ||
          m.hasSkillFiles,
      );
      return members
        .sort((a, b) => {
          const aGuide = a.itemType === "guide" ? 0 : 1;
          const bGuide = b.itemType === "guide" ? 0 : 1;
          if (aGuide !== bGuide) return aGuide - bGuide;
          return a.slug.localeCompare(b.slug);
        })
        .map((m) => ({
          slug: m.slug,
          title: m.title,
          description: m.description,
          runtime: m.runtime,
          requires: SkillEligibilityPolicy.parseRequiresFromFrontmatter(
            m.contentBody,
            m.runtime,
            m.slug,
          ),
          deliveryHint: m.itemType === "guide" ? "agents_routed" : "skill",
          descriptionTokenEstimate: TokenEstimatePolicy.estimateSkillDescription({
            slug: m.slug,
            title: m.title,
            description: m.description,
          }),
          bodyTokenEstimate: TokenEstimatePolicy.estimateText(m.contentBody),
          fileCount: m.hasSkillFiles ? 1 : 0,
        }));
    }

    const hasSelfSkill =
      (params.item.itemType === "app" ||
        params.item.itemType === "skill" ||
        params.item.itemType === "guide") &&
      (Boolean(params.item.contentBody?.trim()) || params.hasSkillFiles);
    if (!hasSelfSkill) {
      return [];
    }

    return [
      {
        slug: params.item.slug,
        title: params.item.title,
        description: params.item.description,
        runtime: params.item.runtime,
        requires: SkillEligibilityPolicy.parseRequiresFromFrontmatter(
          params.item.contentBody,
          params.item.runtime,
          params.item.slug,
        ),
        deliveryHint: params.item.itemType === "guide" ? "agents_routed" : "skill",
        descriptionTokenEstimate: TokenEstimatePolicy.estimateSkillDescription({
          slug: params.item.slug,
          title: params.item.title,
          description: params.item.description,
        }),
        bodyTokenEstimate: TokenEstimatePolicy.estimateText(params.item.contentBody),
        fileCount: params.fallbackFileCount ?? (params.hasSkillFiles ? 1 : 0),
      },
    ];
  }

  private static resolvePackageMcpServers(params: {
    item: CatalogItem;
    manifest: AppManifest | null;
    storedServers: ReadonlyArray<PluginMcpServer>;
  }): PluginMcpServerSummary[] {
    if (params.storedServers.length > 0) {
      return params.storedServers.map((s) => PluginService.toPluginMcpServerSummary(s));
    }
    const mcpUrl = PluginService.resolveMcpUrl(params.item, params.manifest);
    if (!mcpUrl || !/^https?:\/\//i.test(mcpUrl)) return [];
    if (params.item.itemType === "mcp") {
      const rawTransport =
        typeof params.item.spec.transport === "string"
          ? params.item.spec.transport.trim().toLowerCase()
          : "http";
      if (rawTransport === "stdio") return [];
    }
    return [
      {
        serverKey: "default",
        title: params.item.title,
        transport: PluginService.resolveMcpTransport(params.item),
        mcpUrl,
        headers: PluginService.resolveMcpHeaders(params.item) ?? {},
        cachedToolCount: 0,
        cachedToolsTokenEstimate: 0,
        cachedTools: [],
        toolsSyncedAt: null,
      },
    ];
  }

  private static computePackageStats(
    skills: ReadonlyArray<PluginSkillSummary>,
    mcpServers: ReadonlyArray<PluginMcpServerSummary>,
    pluginSlug?: string,
  ): {
    agentConnectable: boolean;
    preloadTokenEstimate: number;
    skillCount: number;
    mcpToolCount: number;
  } {
    const targetPluginMcpRefs: string[] = [];
    if (mcpServers.length > 0) {
      if (pluginSlug) targetPluginMcpRefs.push(pluginSlug);
      for (const server of mcpServers) {
        if (server.serverKey) targetPluginMcpRefs.push(server.serverKey);
      }
    }
    const defaultAgentCaps = SkillEligibilityPolicy.buildAgentCapabilities({
      targetPluginMcpRefs,
    });
    const eligibleSkills = skills.filter(
      (s) => SkillEligibilityPolicy.evaluateSkillEligibility(s.requires, defaultAgentCaps).eligible,
    );
    return {
      // ADR-0020: 플러그인 연결은 스킬/MCP 존재 여부만 확인하고, 실행 자격은 역량 정책으로 분리 판정합니다.
      agentConnectable: skills.length > 0 || mcpServers.length > 0,
      preloadTokenEstimate:
        eligibleSkills.reduce((sum, s) => sum + s.descriptionTokenEstimate, 0) +
        mcpServers.reduce((sum, m) => sum + m.cachedToolsTokenEstimate, 0),
      skillCount: skills.length,
      mcpToolCount: mcpServers.reduce((sum, m) => sum + m.cachedToolCount, 0),
    };
  }

  private async loadSourceMetaMap(
    items: ReadonlyArray<CatalogItem>,
  ): Promise<Map<string, PluginSourceMeta>> {
    const map = new Map<string, PluginSourceMeta>();
    const repoCache = new Map<
      string,
      { repoFullName: string; webUrl: string; defaultBranch: string; connectionId: string } | null
    >();
    const feedCache = new Map<
      string,
      { slug: string; name: string; repoUrl: string; gitRef: string } | null
    >();

    for (const item of items) {
      let meta: PluginSourceMeta = {
        sourceRepoFullName: null,
        sourceWebUrl: null,
        sourceBranch: null,
        sourceConnectionId: null,
        sourcePublicSlug: null,
      };

      if (item.sourceRepoId && this.gitConnectionRepo) {
        let repoInfo = repoCache.get(item.sourceRepoId);
        if (repoInfo === undefined) {
          const repo = await this.gitConnectionRepo.findRepoById(item.sourceRepoId);
          repoInfo = repo
            ? {
                repoFullName: repo.repoFullName,
                webUrl: repo.webUrl,
                defaultBranch: repo.defaultBranch,
                connectionId: repo.connectionId,
              }
            : null;
          repoCache.set(item.sourceRepoId, repoInfo);
        }
        if (repoInfo) {
          meta = {
            ...meta,
            sourceRepoFullName: repoInfo.repoFullName,
            sourceWebUrl: repoInfo.webUrl,
            sourceBranch: repoInfo.defaultBranch,
            sourceConnectionId: repoInfo.connectionId,
          };
        }
      } else if (item.feedSourceId && this.feedSourceRepo) {
        let feedInfo = feedCache.get(item.feedSourceId);
        if (feedInfo === undefined) {
          const feed = await this.feedSourceRepo.findById(item.feedSourceId);
          feedInfo = feed
            ? {
                slug: feed.slug,
                name: feed.name,
                repoUrl: feed.repoUrl.replace(/\.git$/i, ""),
                gitRef: feed.gitRef,
              }
            : null;
          feedCache.set(item.feedSourceId, feedInfo);
        }
        if (feedInfo) {
          meta = {
            ...meta,
            sourceRepoFullName: feedInfo.name,
            sourceWebUrl: feedInfo.repoUrl,
            sourceBranch: feedInfo.gitRef,
            sourcePublicSlug: feedInfo.slug,
          };
        }
      }
      map.set(item.id, meta);
    }

    return map;
  }

  private static toSummaryView(
    item: CatalogItem,
    manifest: AppManifest | null,
    hasOrgInstall: boolean,
    favorited: boolean,
    hasSkillFiles = false,
    memberCount = 0,
    skills: PluginSkillSummary[] = [],
    mcpServers: PluginMcpServerSummary[] = [],
    extra?: PluginExtraViewMeta,
  ): PluginSummaryView {
    const capabilities = PluginService.resolveCapabilities(item, manifest);
    const { installed, installStatus } = PluginService.resolveInstallState(
      item,
      manifest,
      hasOrgInstall,
    );
    const launchUrl = manifest?.launchUrl ?? null;
    const mcpUrl = PluginService.resolveMcpUrl(item, manifest);
    const hasSkill =
      item.itemType === "skill" ||
      item.itemType === "guide" ||
      capabilities.includes("skill") ||
      Boolean(item.contentBody?.trim()) ||
      hasSkillFiles ||
      skills.length > 0;
    const hasMcp = capabilities.includes("mcp") || Boolean(mcpUrl) || mcpServers.length > 0;
    const stats = PluginService.computePackageStats(skills, mcpServers, item.slug);
    const teamSidebarVisible = extra?.teamSidebarVisible ?? true;
    const teamSidebarOrder = extra?.teamSidebarOrder ?? 100;
    const sidebarHiddenByUser = extra?.sidebarHiddenByUser ?? null;
    const sidebarPositionByUser = extra?.sidebarPositionByUser ?? null;
    const effectiveSidebarVisible =
      hasOrgInstall && (sidebarHiddenByUser !== null ? !sidebarHiddenByUser : teamSidebarVisible);
    const effectiveSidebarOrder =
      sidebarPositionByUser !== null ? sidebarPositionByUser : teamSidebarOrder;

    return {
      id: item.id,
      slug: item.slug,
      itemType: item.itemType,
      canonicalKey: item.canonicalKey,
      title: item.title,
      description: item.description,
      category: item.pluginCategory,
      isFeatured: item.isFeatured,
      sourceOrigin: item.sourceOrigin,
      version: item.version,
      iconUrl: item.iconUrl,
      homepageUrl: item.homepageUrl,
      tags: [...item.tags],
      capabilities,
      contextTokenEstimate: PluginService.resolveTokenEstimate(item),
      memberCount,
      skills,
      mcpServers,
      agentConnectable: stats.agentConnectable,
      preloadTokenEstimate: stats.preloadTokenEstimate,
      skillCount: stats.skillCount,
      mcpToolCount: stats.mcpToolCount,
      installed,
      installStatus,
      hasUi: capabilities.includes("ui") || Boolean(launchUrl),
      hasSkill,
      hasMcp,
      launchUrl,
      adminUrl: manifest?.adminUrl ?? null,
      mcpUrl,
      authMode: manifest?.authMode ?? null,
      sourceRepoId: item.sourceRepoId ?? manifest?.sourceRepoId ?? null,
      sourcePath: manifest?.sourcePath ?? item.sourcePath ?? null,
      sourceDisconnected: manifest?.sourceDisconnected ?? false,
      sourceDisconnectedReason: manifest?.sourceDisconnectedReason ?? null,
      sourceCommitSha: item.sourceCommitSha,
      sourceLastSyncedAt: item.sourceLastSyncedAt?.toISOString() ?? null,
      sourceDiagnostics: item.sourceDiagnostics.map((d) => ({ ...d })),
      sourceRepoFullName: extra?.sourceRepoFullName ?? null,
      sourceWebUrl: extra?.sourceWebUrl ?? null,
      sourceBranch: extra?.sourceBranch ?? null,
      sourceConnectionId: extra?.sourceConnectionId ?? null,
      sourcePublicSlug: extra?.sourcePublicSlug ?? null,
      teamSidebarVisible,
      teamSidebarOrder,
      sidebarHiddenByUser,
      sidebarPositionByUser,
      effectiveSidebarVisible,
      effectiveSidebarOrder,
      favorited,
      updatedAt: item.updatedAt.toISOString(),
    };
  }

  private static toDetailView(
    item: CatalogItem,
    manifest: AppManifest | null,
    hasOrgInstall: boolean,
    favorited: boolean,
    detail: {
      refs: Array<{ targetEntityKey: string; refField: string }>;
      files: PluginDetailView["files"];
      bundleMembers: Array<Omit<PluginBundleMemberView, "hasSkillFiles">>;
    } | null,
    connectedAgents: PluginConnectedAgentSummary[] = [],
    creator: PluginCreatorSummary | null = null,
    skillFileItemIds: ReadonlySet<string> = new Set(),
    packageData: PluginPackageDataMaps = {
      skillsByItemId: new Map(),
      fileCountBySkillId: new Map(),
      mcpServersByItemId: new Map(),
    },
    extra?: PluginExtraViewMeta,
  ): PluginDetailView {
    const files = detail?.files ?? [];
    const bundleMembers: PluginBundleMemberView[] = (detail?.bundleMembers ?? []).map(
      (member) => ({
        ...member,
        hasSkillFiles: skillFileItemIds.has(member.id),
      }),
    );
    const memberCount = item.itemType === "bundle" ? bundleMembers.length : 0;
    const skills = PluginService.resolvePackageSkills({
      item,
      storedSkills: packageData.skillsByItemId.get(item.id) ?? [],
      fileCountBySkillId: packageData.fileCountBySkillId,
      hasSkillFiles: files.length > 0,
      fallbackFileCount: files.length,
      fallbackMembers: bundleMembers.map((m) => ({
        slug: m.slug,
        itemType: m.itemType,
        title: m.title,
        description: m.description,
        runtime: m.runtime,
        contentBody: null,
        hasSkillFiles: m.hasSkillFiles,
      })),
    });
    const mcpServers = PluginService.resolvePackageMcpServers({
      item,
      manifest,
      storedServers: packageData.mcpServersByItemId.get(item.id) ?? [],
    });
    const summary = PluginService.toSummaryView(
      item,
      manifest,
      hasOrgInstall,
      favorited,
      files.length > 0,
      memberCount,
      skills,
      mcpServers,
      extra,
    );
    const connectionSummary = PluginService.buildConnectionSummary(
      item,
      manifest,
      summary.installed,
      summary.installStatus,
    );
    const requestedScopes = manifest ? [...manifest.requestedScopes] : [];
    const browserPermissions = manifest ? [...manifest.browserPermissions] : [];
    const allowedRoleIds = manifest ? [...manifest.allowedGroupIds] : [];
    const hasAccount =
      manifest?.authMode === "oauth" ||
      Boolean(manifest?.oauthClientId) ||
      requestedScopes.length > 0;
    const hasPermissions =
      requestedScopes.length > 0 || browserPermissions.length > 0 || allowedRoleIds.length > 0;

    return {
      ...summary,
      visibility: item.visibility,
      runtime: item.runtime,
      status: item.status,
      screenshots: [...item.screenshots],
      contentBody: item.contentBody,
      allowedOrigins: manifest ? [...manifest.allowedOrigins] : [],
      oauthClientId: manifest?.oauthClientId ?? null,
      requestedScopes,
      browserPermissions,
      allowedRoleIds,
      pendingManifest: manifest?.pendingManifestJson
        ? structuredClone(manifest.pendingManifestJson)
        : null,
      hasAccount,
      hasPermissions,
      refs: detail?.refs ?? [],
      files,
      bundleMembers,
      connectedAgents,
      creator,
      accountSummary: PluginService.buildAccountSummary(manifest, connectionSummary),
      connectionSummary,
      createdAt: item.createdAt.toISOString(),
    };
  }
}

interface PluginPackageDataMaps {
  skillsByItemId: Map<string, PluginSkill[]>;
  fileCountBySkillId: Map<string, number>;
  mcpServersByItemId: Map<string, PluginMcpServer[]>;
}

interface PluginSourceMeta {
  sourceRepoFullName: string | null;
  sourceWebUrl: string | null;
  sourceBranch: string | null;
  sourceConnectionId: string | null;
  sourcePublicSlug: string | null;
}

interface PluginExtraViewMeta extends PluginSourceMeta {
  teamSidebarVisible: boolean;
  teamSidebarOrder: number;
  sidebarHiddenByUser: boolean | null;
  sidebarPositionByUser: number | null;
}
