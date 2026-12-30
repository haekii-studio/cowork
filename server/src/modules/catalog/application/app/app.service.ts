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
} from "../../../identity";
import { AppInstallation, type AppInstallScope } from "../../domain/app/app-installation";
import { AppManifest } from "../../domain/app/app-manifest";
import {
  APP_REPOSITORY_TOKEN,
  type AppCatalogRecord,
  type AppRepository,
  type UserAppFavoriteRecord,
  type UserPluginSidebarPrefRecord,
} from "../../domain/app/app.repository";
import {
  FEED_SOURCE_REPOSITORY_TOKEN,
  type FeedSourceRepository,
} from "../../domain/feed-source/feed-source.repository";
import {
  GIT_CONNECTION_REPOSITORY_TOKEN,
  type GitConnectionRepository,
} from "../../domain/git-connection/git-connection.repository";
import { CatalogItem } from "../../domain/item/catalog-item";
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
  ARTIFACT_BLOB_STORAGE_TOKEN,
  type ArtifactBlobStoragePort,
} from "../../domain/storage/artifact-blob-storage.port";
import {
  prepareSkillFilePayloads,
  type IncomingSkillFilePayload,
} from "../../domain/storage/skill-file-payload.policy";
import { CatalogErrorCode } from "../catalog.error-code";
import { CATALOG_QUERY_TOKEN, type CatalogQuery } from "../catalog.query";
import type { CatalogSkillFileSummary } from "../../catalog.facade";
import type { AppCapability } from "../../domain/app/app-manifest";
import type {
  ApproveAppRequest,
  InstallAppRequest,
  RegisterAppRequest,
  UpdateAppRequest,
} from "./app.requests";
import type {
  AdminAppNavItemView,
  AppDetailView,
  AppSummaryView,
  FavoriteAppItemView,
  RegisteredAppView,
} from "./app.views";

@Injectable()
export class AppService {
  constructor(
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(CATALOG_ITEM_REPOSITORY_TOKEN)
    private readonly itemRepo: CatalogItemRepository,
    @Inject(APP_REPOSITORY_TOKEN)
    private readonly appRepo: AppRepository,
    @Inject(IDENTITY_FACADE_TOKEN)
    private readonly identityFacade: IdentityFacade,
    @Inject(AUDIT_FACADE_TOKEN)
    private readonly auditFacade: AuditFacade,
    @Optional()
    @Inject(ARTIFACT_BLOB_STORAGE_TOKEN)
    private readonly blobStorage?: ArtifactBlobStoragePort,
    @Optional()
    @Inject(CATALOG_QUERY_TOKEN)
    private readonly catalogQuery?: CatalogQuery,
    @Optional()
    @Inject(PLUGIN_PACKAGE_REPOSITORY_TOKEN)
    private readonly packageRepo?: PluginPackageRepository,
    @Optional()
    @Inject(GIT_CONNECTION_REPOSITORY_TOKEN)
    private readonly gitConnectionRepo?: GitConnectionRepository,
    @Optional()
    @Inject(FEED_SOURCE_REPOSITORY_TOKEN)
    private readonly feedSourceRepo?: FeedSourceRepository,
  ) {}

  async registerApp(
    principal: AuthPrincipal,
    body: RegisterAppRequest,
  ): Promise<RegisteredAppView> {
    const slug = body.slug.trim().toLowerCase();
    const canonicalKey = CatalogItem.buildCanonicalKey("app", slug);
    const now = this.clock.now();

    const normalizedContentBody =
      body.contentBody !== undefined ? (body.contentBody?.replace(/\r\n/g, "\n") ?? null) : null;
    if (normalizedContentBody) {
      AppService.assertNoSecretsInSkillBody(normalizedContentBody);
    }
    const storedFiles = body.files
      ? await this.prepareAndStoreSkillFiles(body.files, `app.${slug}`)
      : [];
    const hasSkillData = Boolean(normalizedContentBody?.trim()) || storedFiles.length > 0;
    const derivedCaps = AppService.resolveNextCapabilities({
      requested: body.capabilities,
      existing: ["ui"],
      mcpUrl: body.mcpUrl ?? null,
      hasSkillData,
    });

    const result = await this.tx.inWriteTx(async () => {
      const existing = await this.itemRepo.findByCanonicalKey(canonicalKey);
      if (existing) {
        throw new BusinessException(CatalogErrorCode.ITEM_ALREADY_EXISTS);
      }

      const item = CatalogItem.create({
        id: crypto.randomUUID(),
        itemType: "app",
        slug,
        title: body.title,
        description: body.description,
        visibility: body.visibility,
        origin: "local",
        feedSourceId: null,
        sourceOrigin: "org",
        audience: "all",
        runtime: "universal",
        autonomy: null,
        tier: null,
        status: "verified",
        version: body.version,
        iconUrl: body.iconUrl ?? null,
        homepageUrl: body.homepageUrl ?? null,
        screenshots: body.screenshots ?? [],
        activation: {},
        tags: body.tags ?? [],
        contextTokenEstimate: normalizedContentBody?.trim()
          ? Math.max(1, Math.ceil(normalizedContentBody.length / 4))
          : null,
        spec: {
          launchUrl: body.launchUrl,
          adminUrl: body.adminUrl ?? null,
          mcpUrl: body.mcpUrl ?? null,
          authMode: body.authMode,
          capabilities: derivedCaps,
        },
        contentBody: normalizedContentBody,
        actorId: principal.userId,
        now,
      });

      const manifest = AppManifest.create({
        catalogItemId: item.id,
        launchUrl: body.launchUrl,
        adminUrl: body.adminUrl ?? null,
        mcpUrl: body.mcpUrl ?? null,
        allowedOrigins: body.allowedOrigins ?? [],
        authMode: body.authMode,
        capabilities: derivedCaps,
        requestedScopes: body.requestedScopes ?? [],
        browserPermissions: body.browserPermissions ?? [],
        allowedGroupIds: body.allowedRoleIds ?? body.allowedGroupIds ?? [],
        approvalStatus: "approved",
        now,
      });

      let provisioned: ProvisionedOAuthClient | null = null;
      if (manifest.authMode === "oauth") {
        provisioned = await this.identityFacade.provisionOAuthClient({
          appSlug: item.slug,
          name: item.title,
          redirectUris: body.redirectUris ?? [],
          allowedOrigins: manifest.allowedOrigins,
          allowedScopes: manifest.requestedScopes,
        });
        manifest.bindOAuthClient(provisioned.clientId, now);
      }

      await this.itemRepo.save(item);
      await this.appRepo.saveManifest(manifest);
      if (body.files !== undefined) {
        await this.itemRepo.replaceSkillFiles(item.id, storedFiles, now);
      }
      await this.syncPackageRecords(item, manifest, body.files !== undefined ? storedFiles : undefined, now);

      const installations: AppInstallation[] = [];
      if (body.installForOrg) {
        const orgInstall = AppInstallation.create({
          id: crypto.randomUUID(),
          catalogItemId: item.id,
          scope: "org",
          userId: null,
          pinned: body.pinned,
          now,
        });
        await this.appRepo.saveInstallation(orgInstall);
        installations.push(orgInstall);
      }

      const detail = this.catalogQuery
        ? await this.catalogQuery.findDetailByCanonicalKey(item.canonicalKey)
        : null;

      return {
        app: AppService.toDetailView({ item, manifest }, installations, null, detail?.files ?? []),
        oauthCredentials: provisioned
          ? {
              clientId: provisioned.clientId,
              clientSecret: provisioned.clientSecret,
            }
          : null,
      };
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: slug,
      action: "app.registered",
      targetType: "app",
      targetId: result.app.id,
      metadata: {
        authMode: result.app.authMode,
        browserPermissions: result.app.browserPermissions,
        launchUrl: result.app.launchUrl,
        hasAdminUrl: Boolean(result.app.adminUrl),
      },
    });

    return result;
  }

  async updateApp(
    principal: AuthPrincipal,
    slug: string,
    body: UpdateAppRequest,
  ): Promise<RegisteredAppView> {
    const now = this.clock.now();
    const normalizedContentBody =
      body.contentBody !== undefined ? (body.contentBody?.replace(/\r\n/g, "\n") ?? null) : undefined;
    if (normalizedContentBody) {
      AppService.assertNoSecretsInSkillBody(normalizedContentBody);
    }
    const storedFiles =
      body.files !== undefined
        ? await this.prepareAndStoreSkillFiles(body.files, `app.${slug.trim().toLowerCase()}`)
        : undefined;

    const result = await this.tx.inWriteTx(async () => {
      const record = await this.appRepo.findAppBySlug(slug);
      if (!record) {
        throw new BusinessException(CatalogErrorCode.APP_NOT_FOUND);
      }

      const previousClientId = record.manifest.oauthClientId;
      const nextContentBody =
        normalizedContentBody !== undefined ? normalizedContentBody : record.item.contentBody;
      const nextMcpUrl = body.mcpUrl !== undefined ? body.mcpUrl : record.manifest.mcpUrl;
      const hasSkillData =
        Boolean(nextContentBody?.trim()) || (storedFiles !== undefined && storedFiles.length > 0);
      const nextCapabilities = AppService.resolveNextCapabilities({
        requested: body.capabilities,
        existing: record.manifest.capabilities,
        mcpUrl: nextMcpUrl,
        hasSkillData,
      });

      record.manifest.update(
        {
          launchUrl: body.launchUrl,
          adminUrl: body.adminUrl,
          mcpUrl: body.mcpUrl,
          allowedOrigins: body.allowedOrigins,
          authMode: body.authMode,
          capabilities: nextCapabilities,
          requestedScopes: body.requestedScopes,
          browserPermissions: body.browserPermissions,
          allowedGroupIds: body.allowedRoleIds ?? body.allowedGroupIds,
        },
        now,
      );

      record.item.update(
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
          contextTokenEstimate:
            normalizedContentBody !== undefined
              ? normalizedContentBody?.trim()
                ? Math.max(1, Math.ceil(normalizedContentBody.length / 4))
                : null
              : undefined,
          spec: {
            ...record.item.spec,
            launchUrl: record.manifest.launchUrl,
            adminUrl: record.manifest.adminUrl,
            mcpUrl: record.manifest.mcpUrl,
            authMode: record.manifest.authMode,
            capabilities: [...record.manifest.capabilities],
          },
        },
        principal.userId,
        now,
      );

      let provisioned: ProvisionedOAuthClient | null = null;
      if (record.manifest.authMode === "oauth") {
        if (!record.manifest.oauthClientId) {
          provisioned = await this.identityFacade.provisionOAuthClient({
            appSlug: record.item.slug,
            name: record.item.title,
            redirectUris: body.redirectUris ?? [],
            allowedOrigins: record.manifest.allowedOrigins,
            allowedScopes: record.manifest.requestedScopes,
          });
          record.manifest.bindOAuthClient(provisioned.clientId, now);
        } else {
          await this.identityFacade.syncOAuthClient({
            clientId: record.manifest.oauthClientId,
            name: record.item.title,
            redirectUris: body.redirectUris ?? [],
            allowedOrigins: record.manifest.allowedOrigins,
            allowedScopes: record.manifest.requestedScopes,
            isActive: true,
          });
        }
      } else if (previousClientId) {
        await this.identityFacade.syncOAuthClient({
          clientId: previousClientId,
          name: record.item.title,
          redirectUris: [],
          allowedOrigins: [],
          allowedScopes: [],
          isActive: false,
        });
      }

      await this.itemRepo.save(record.item);
      await this.appRepo.saveManifest(record.manifest);
      if (storedFiles !== undefined) {
        await this.itemRepo.replaceSkillFiles(record.item.id, storedFiles, now);
      }
      await this.syncPackageRecords(record.item, record.manifest, storedFiles, now);

      const [installations, favorites, detail] = await Promise.all([
        this.appRepo.listInstallationsForUser(principal.userId),
        this.appRepo.listFavoritesForUser(principal.userId),
        this.catalogQuery
          ? this.catalogQuery.findDetailByCanonicalKey(record.item.canonicalKey)
          : Promise.resolve(null),
      ]);
      const itemInstalls = installations.filter((i) => i.catalogItemId === record.item.id);
      const fav = favorites.find((f) => f.catalogItemId === record.item.id) ?? null;

      return {
        app: AppService.toDetailView(record, itemInstalls, fav, detail?.files ?? []),
        oauthCredentials: provisioned
          ? {
              clientId: provisioned.clientId,
              clientSecret: provisioned.clientSecret,
            }
          : null,
      };
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: result.app.slug,
      action: "app.updated",
      targetType: "app",
      targetId: result.app.id,
      metadata: {
        authMode: result.app.authMode,
        browserPermissions: result.app.browserPermissions,
        launchUrl: result.app.launchUrl,
      },
    });

    return result;
  }

  /**
   * Git에서 자동 감지된 미설치 앱(pending_install)을 설치·SSO 활성화하거나,
   * 스코프/기기 권한/Origin 변경으로 멈춘 재승인 대기 앱(pending_reapproval)을 승인·반영합니다.
   */
  async approveApp(
    principal: AuthPrincipal,
    slug: string,
    body: ApproveAppRequest,
  ): Promise<RegisteredAppView> {
    const now = this.clock.now();

    const result = await this.tx.inWriteTx(async () => {
      const record = await this.appRepo.findAppBySlug(slug);
      if (!record) {
        throw new BusinessException(CatalogErrorCode.APP_NOT_FOUND);
      }

      const prevStatus = record.manifest.approvalStatus;
      if (prevStatus === "approved") {
        throw new BusinessException(CatalogErrorCode.APP_REAPPROVAL_NOT_PENDING);
      }

      let redirectUris: string[];
      if (prevStatus === "pending_reapproval" && record.manifest.pendingManifestJson) {
        const pending = record.manifest.pendingManifestJson;
        redirectUris = pending.redirectUris ?? [];
        record.manifest.approvePendingUpdate(now);
        record.item.update(
          {
            title: pending.title,
            description: pending.description,
            version: pending.version,
            iconUrl: pending.iconUrl,
            homepageUrl: pending.homepageUrl,
            tags: pending.tags,
            status: "verified",
            spec: {
              ...record.item.spec,
              launchUrl: record.manifest.launchUrl,
              adminUrl: record.manifest.adminUrl,
              mcpUrl: record.manifest.mcpUrl,
              authMode: record.manifest.authMode,
              capabilities: [...record.manifest.capabilities],
              redirectUris,
            },
          },
          principal.userId,
          now,
        );
      } else {
        const specRedirect = Array.isArray(record.item.spec.redirectUris)
          ? record.item.spec.redirectUris.filter((u): u is string => typeof u === "string")
          : [];
        redirectUris = specRedirect;
        const nextAllowedRoles = body.allowedRoleIds ?? body.allowedGroupIds;
        if (nextAllowedRoles !== undefined) {
          record.manifest.update({ allowedGroupIds: nextAllowedRoles }, now);
        }
        record.manifest.approveInstallation(now);
        record.item.update({ status: "verified" }, principal.userId, now);
      }

      let provisioned: ProvisionedOAuthClient | null = null;
      if (record.manifest.authMode === "oauth") {
        if (!record.manifest.oauthClientId) {
          provisioned = await this.identityFacade.provisionOAuthClient({
            appSlug: record.item.slug,
            name: record.item.title,
            redirectUris,
            allowedOrigins: record.manifest.allowedOrigins,
            allowedScopes: record.manifest.requestedScopes,
          });
          record.manifest.bindOAuthClient(provisioned.clientId, now);
        } else {
          await this.identityFacade.syncOAuthClient({
            clientId: record.manifest.oauthClientId,
            name: record.item.title,
            redirectUris,
            allowedOrigins: record.manifest.allowedOrigins,
            allowedScopes: record.manifest.requestedScopes,
            isActive: true,
          });
        }
      }

      await this.itemRepo.save(record.item);
      await this.appRepo.saveManifest(record.manifest);
      if (prevStatus === "pending_reapproval") {
        await this.syncPackageRecords(record.item, record.manifest, undefined, now);
      }

      if (prevStatus === "pending_install" && body.installForOrg) {
        const existingInstall = await this.appRepo.findInstallation({
          catalogItemId: record.item.id,
          scope: "org",
          userId: null,
        });
        if (!existingInstall) {
          const orgInstall = AppInstallation.create({
            id: crypto.randomUUID(),
            catalogItemId: record.item.id,
            scope: "org",
            userId: null,
            pinned: false,
            now,
          });
          await this.appRepo.saveInstallation(orgInstall);
        }
      }

      const [installations, favorites] = await Promise.all([
        this.appRepo.listInstallationsForUser(principal.userId),
        this.appRepo.listFavoritesForUser(principal.userId),
      ]);
      const itemInstalls = installations.filter((i) => i.catalogItemId === record.item.id);
      const fav = favorites.find((f) => f.catalogItemId === record.item.id) ?? null;

      return {
        app: AppService.toDetailView(record, itemInstalls, fav),
        oauthCredentials: provisioned
          ? {
              clientId: provisioned.clientId,
              clientSecret: provisioned.clientSecret,
            }
          : null,
      };
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: result.app.slug,
      action: "app.approved",
      targetType: "app",
      targetId: result.app.id,
      metadata: {
        authMode: result.app.authMode,
        browserPermissions: result.app.browserPermissions,
        requestedScopes: result.app.requestedScopes,
      },
    });

    return result;
  }

  async rejectPendingAppUpdate(principal: AuthPrincipal, slug: string): Promise<AppDetailView> {
    const now = this.clock.now();
    const detail = await this.tx.inWriteTx(async () => {
      const record = await this.appRepo.findAppBySlug(slug);
      if (!record) {
        throw new BusinessException(CatalogErrorCode.APP_NOT_FOUND);
      }
      if (record.manifest.approvalStatus !== "pending_reapproval") {
        throw new BusinessException(CatalogErrorCode.APP_REAPPROVAL_NOT_PENDING);
      }
      record.manifest.rejectPendingUpdate(now);
      await this.appRepo.saveManifest(record.manifest);

      const [installations, favorites] = await Promise.all([
        this.appRepo.listInstallationsForUser(principal.userId),
        this.appRepo.listFavoritesForUser(principal.userId),
      ]);
      const itemInstalls = installations.filter((i) => i.catalogItemId === record.item.id);
      const fav = favorites.find((f) => f.catalogItemId === record.item.id) ?? null;
      return AppService.toDetailView(record, itemInstalls, fav);
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: detail.slug,
      action: "app.reapproval_rejected",
      targetType: "app",
      targetId: detail.id,
    });

    return detail;
  }

  async deleteApp(principal: AuthPrincipal, slug: string): Promise<void> {
    const now = this.clock.now();
    const deleted = await this.tx.inWriteTx(async () => {
      const record = await this.appRepo.findAppBySlug(slug);
      if (!record) {
        throw new BusinessException(CatalogErrorCode.APP_NOT_FOUND);
      }
      record.item.softDelete(principal.userId, now);
      await this.itemRepo.save(record.item);

      if (record.manifest.oauthClientId) {
        await this.identityFacade.syncOAuthClient({
          clientId: record.manifest.oauthClientId,
          name: record.item.title,
          redirectUris: [],
          allowedOrigins: [],
          allowedScopes: [],
          isActive: false,
        });
      }
      return record.item;
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: deleted.slug,
      action: "app.deleted",
      targetType: "app",
      targetId: deleted.id,
    });
  }

  async listAccessibleApps(principal: AuthPrincipal): Promise<AppSummaryView[]> {
    const userGroupIds = await this.identityFacade.listUserRoleIds(principal.userId);
    const [records, installations, favorites, sidebarPrefs] = await this.tx.inReadTx(async () =>
      Promise.all([
        this.appRepo.listAllApps(),
        this.appRepo.listInstallationsForUser(principal.userId),
        this.appRepo.listFavoritesForUser(principal.userId),
        this.appRepo.listSidebarPrefsForUser(principal.userId),
      ]),
    );

    const installsByItemId = new Map<string, AppInstallation[]>();
    for (const inst of installations) {
      const list = installsByItemId.get(inst.catalogItemId) ?? [];
      list.push(inst);
      installsByItemId.set(inst.catalogItemId, list);
    }

    const favByItemId = new Map(favorites.map((f) => [f.catalogItemId, f]));
    const prefByItemId = new Map(sidebarPrefs.map((p) => [p.catalogItemId, p]));
    const sourceMetaMap = await this.tx.inReadTx(() => this.loadSourceMetaMap(records));

    return records
      .filter((record) => record.manifest.isAccessibleTo(principal.role, userGroupIds))
      .map((record) =>
        AppService.toSummaryView(
          record,
          installsByItemId.get(record.item.id) ?? [],
          favByItemId.get(record.item.id) ?? null,
          prefByItemId.get(record.item.id) ?? null,
          sourceMetaMap.get(record.item.id) ?? null,
        ),
      );
  }

  /**
   * 현재 사용자가 접근 권한을 보유한 즐겨찾기 인앱만 정렬 순서대로 반환합니다.
   * 삭제·비활성화되거나 그룹 권한이 회수된 앱은 자동 필터링되어 사이드바에 깨진 항목이 남지 않습니다.
   */
  async listFavoriteApps(principal: AuthPrincipal): Promise<FavoriteAppItemView[]> {
    const userGroupIds = await this.identityFacade.listUserRoleIds(principal.userId);
    const [records, favorites] = await this.tx.inReadTx(async () =>
      Promise.all([
        this.appRepo.listAllApps(),
        this.appRepo.listFavoritesForUser(principal.userId),
      ]),
    );

    const accessibleById = new Map<string, AppCatalogRecord>();
    for (const record of records) {
      if (
        record.manifest.approvalStatus !== "pending_install" &&
        record.manifest.isAccessibleTo(principal.role, userGroupIds)
      ) {
        accessibleById.set(record.item.id, record);
      }
    }

    const items: FavoriteAppItemView[] = [];
    for (const fav of favorites) {
      const record = accessibleById.get(fav.catalogItemId);
      if (!record) continue;
      items.push({
        slug: record.item.slug,
        title: record.item.title,
        iconUrl: record.item.iconUrl,
        launchUrl: record.manifest.launchUrl,
        authMode: record.manifest.authMode,
        capabilities: [...record.manifest.capabilities],
        position: fav.position,
      });
    }
    return items;
  }

  async addFavoriteApp(principal: AuthPrincipal, slug: string): Promise<FavoriteAppItemView[]> {
    const userGroupIds = await this.identityFacade.listUserRoleIds(principal.userId);
    const now = this.clock.now();

    await this.tx.inWriteTx(async () => {
      const record = await this.appRepo.findAppBySlug(slug);
      if (!record) {
        throw new BusinessException(CatalogErrorCode.APP_NOT_FOUND);
      }
      if (record.manifest.approvalStatus === "pending_install") {
        throw new BusinessException(CatalogErrorCode.APP_NOT_APPROVED);
      }
      if (!record.manifest.isAccessibleTo(principal.role, userGroupIds)) {
        throw new BusinessException(CatalogErrorCode.APP_ACCESS_DENIED);
      }
      await this.appRepo.addFavorite(principal.userId, record.item.id, now);
    });

    return this.listFavoriteApps(principal);
  }

  async removeFavoriteApp(principal: AuthPrincipal, slug: string): Promise<void> {
    await this.tx.inWriteTx(async () => {
      const record = await this.appRepo.findAppBySlug(slug);
      if (!record) {
        throw new BusinessException(CatalogErrorCode.APP_NOT_FOUND);
      }
      await this.appRepo.removeFavorite(principal.userId, record.item.id);
    });
  }

  async reorderFavoriteApps(
    principal: AuthPrincipal,
    slugs: ReadonlyArray<string>,
  ): Promise<FavoriteAppItemView[]> {
    await this.tx.inWriteTx(async () => {
      const allApps = await this.appRepo.listAllApps();
      const idBySlug = new Map(allApps.map((r) => [r.item.slug, r.item.id]));
      const orderedIds = slugs
        .map((s) => idBySlug.get(s.trim().toLowerCase()))
        .filter((id): id is string => Boolean(id));
      await this.appRepo.reorderFavorites(principal.userId, orderedIds);
    });

    return this.listFavoriteApps(principal);
  }

  async getAppLaunchContext(principal: AuthPrincipal, slug: string): Promise<AppDetailView> {
    const userGroupIds = await this.identityFacade.listUserRoleIds(principal.userId);
    const { record, installations, favorite, sidebarPref, sourceMeta, files } =
      await this.tx.inReadTx(async () => {
        const found = await this.appRepo.findAppBySlug(slug);
        if (!found) {
          throw new BusinessException(CatalogErrorCode.APP_NOT_FOUND);
        }
        const [userInstalls, favorites, sidebarPrefs, detail, srcMap] = await Promise.all([
          this.appRepo.listInstallationsForUser(principal.userId),
          this.appRepo.listFavoritesForUser(principal.userId),
          this.appRepo.listSidebarPrefsForUser(principal.userId),
          this.catalogQuery
            ? this.catalogQuery.findDetailByCanonicalKey(found.item.canonicalKey)
            : Promise.resolve(null),
          this.loadSourceMetaMap([found]),
        ]);
        return {
          record: found,
          installations: userInstalls.filter((i) => i.catalogItemId === found.item.id),
          favorite: favorites.find((f) => f.catalogItemId === found.item.id) ?? null,
          sidebarPref: sidebarPrefs.find((p) => p.catalogItemId === found.item.id) ?? null,
          sourceMeta: srcMap.get(found.item.id) ?? null,
          files: detail?.files ?? [],
        };
      });

    if (!record.manifest.isAccessibleTo(principal.role, userGroupIds)) {
      throw new BusinessException(CatalogErrorCode.APP_ACCESS_DENIED);
    }

    return AppService.toDetailView(record, installations, favorite, files, sidebarPref, sourceMeta);
  }

  async listAdminNavApps(): Promise<AdminAppNavItemView[]> {
    const [records, orgInstalls] = await this.tx.inReadTx(async () =>
      Promise.all([this.appRepo.listAllApps(), this.appRepo.listOrgInstallations()]),
    );

    const orgInstalledIds = new Set(orgInstalls.map((i) => i.catalogItemId));

    return records
      .filter(
        (record) =>
          Boolean(record.manifest.adminUrl) &&
          record.manifest.approvalStatus !== "pending_install" &&
          orgInstalledIds.has(record.item.id),
      )
      .map((record) => ({
        slug: record.item.slug,
        title: record.item.title,
        iconUrl: record.item.iconUrl,
        adminUrl: record.manifest.adminUrl!,
        allowedOrigins: [...record.manifest.allowedOrigins],
        authMode: record.manifest.authMode,
        oauthClientId: record.manifest.oauthClientId,
        requestedScopes: [...record.manifest.requestedScopes],
      }));
  }

  async installApp(
    principal: AuthPrincipal,
    slug: string,
    body: InstallAppRequest,
  ): Promise<AppDetailView> {
    if (body.scope === "org" && principal.role !== "owner" && principal.role !== "admin") {
      throw new BusinessException(
        CommonErrorCode.FORBIDDEN,
        "조직 전체 인앱 설치는 owner 또는 admin만 수행할 수 있습니다.",
      );
    }

    const userGroupIds = await this.identityFacade.listUserRoleIds(principal.userId);
    const now = this.clock.now();

    const detail = await this.tx.inWriteTx(async () => {
      const record = await this.appRepo.findAppBySlug(slug);
      if (!record) {
        throw new BusinessException(CatalogErrorCode.APP_NOT_FOUND);
      }
      if (!record.manifest.isAccessibleTo(principal.role, userGroupIds)) {
        throw new BusinessException(CatalogErrorCode.APP_ACCESS_DENIED);
      }

      const targetUserId = body.scope === "org" ? null : principal.userId;
      const existing = await this.appRepo.findInstallation({
        catalogItemId: record.item.id,
        scope: body.scope,
        userId: targetUserId,
      });

      if (existing) {
        existing.setPinned(body.pinned);
        await this.appRepo.saveInstallation(existing);
      } else {
        const created = AppInstallation.create({
          id: crypto.randomUUID(),
          catalogItemId: record.item.id,
          scope: body.scope,
          userId: targetUserId,
          pinned: body.pinned,
          now,
        });
        await this.appRepo.saveInstallation(created);
      }

      const [installs, favorites] = await Promise.all([
        this.appRepo.listInstallationsForUser(principal.userId),
        this.appRepo.listFavoritesForUser(principal.userId),
      ]);
      return AppService.toDetailView(
        record,
        installs.filter((i) => i.catalogItemId === record.item.id),
        favorites.find((f) => f.catalogItemId === record.item.id) ?? null,
      );
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: detail.slug,
      action: "app.installed",
      targetType: "app",
      targetId: detail.id,
      metadata: { scope: body.scope, pinned: body.pinned },
    });

    return detail;
  }

  async uninstallApp(
    principal: AuthPrincipal,
    slug: string,
    scope: AppInstallScope,
  ): Promise<void> {
    if (scope === "org" && principal.role !== "owner" && principal.role !== "admin") {
      throw new BusinessException(
        CommonErrorCode.FORBIDDEN,
        "조직 전체 인앱 제거는 owner 또는 admin만 수행할 수 있습니다.",
      );
    }

    const appId = await this.tx.inWriteTx(async () => {
      const record = await this.appRepo.findAppBySlug(slug);
      if (!record) {
        throw new BusinessException(CatalogErrorCode.APP_NOT_FOUND);
      }
      await this.appRepo.deleteInstallation({
        catalogItemId: record.item.id,
        scope,
        userId: scope === "org" ? null : principal.userId,
      });
      return record.item.id;
    });

    await this.auditFacade.record({
      actorUserId: principal.userId,
      appSlug: slug.trim().toLowerCase(),
      action: "app.uninstalled",
      targetType: "app",
      targetId: appId,
      metadata: { scope },
    });
  }

  private async loadSourceMetaMap(
    records: ReadonlyArray<AppCatalogRecord>,
  ): Promise<Map<string, AppSourceMeta>> {
    const map = new Map<string, AppSourceMeta>();
    for (const rec of records) {
      let meta: AppSourceMeta = {
        sourceRepoFullName: null,
        sourceWebUrl: null,
        sourceBranch: null,
        sourceConnectionId: null,
        sourcePublicSlug: null,
      };
      const repoId = rec.manifest.sourceRepoId ?? rec.item.sourceRepoId;
      if (repoId && this.gitConnectionRepo) {
        const repo = await this.gitConnectionRepo.findRepoById(repoId);
        if (repo) {
          meta = {
            ...meta,
            sourceRepoFullName: repo.repoFullName,
            sourceWebUrl: repo.webUrl,
            sourceBranch: repo.defaultBranch,
            sourceConnectionId: repo.connectionId,
          };
        }
      } else if (rec.item.feedSourceId && this.feedSourceRepo) {
        const feed = await this.feedSourceRepo.findById(rec.item.feedSourceId);
        if (feed) {
          meta = {
            ...meta,
            sourceRepoFullName: feed.name,
            sourceWebUrl: feed.repoUrl.replace(/\.git$/i, ""),
            sourceBranch: feed.gitRef,
            sourcePublicSlug: feed.slug,
          };
        }
      }
      map.set(rec.item.id, meta);
    }
    return map;
  }

  private static toSummaryView(
    record: AppCatalogRecord,
    installations: ReadonlyArray<AppInstallation>,
    favorite: UserAppFavoriteRecord | null,
    sidebarPref: UserPluginSidebarPrefRecord | null = null,
    sourceMeta: AppSourceMeta | null = null,
  ): AppSummaryView {
    const installedScopes = Array.from(new Set(installations.map((i) => i.scope)));
    const orgInstall = installations.find((i) => i.scope === "org") ?? null;
    const pinned = installations.some((i) => i.pinned);
    const teamSidebarVisible = orgInstall?.sidebarVisible ?? true;
    const teamSidebarOrder = orgInstall?.sidebarOrder ?? 100;
    const sidebarHiddenByUser = sidebarPref?.hidden ?? null;
    const sidebarPositionByUser = sidebarPref?.position ?? null;
    const effectiveSidebarVisible =
      orgInstall !== null &&
      (sidebarHiddenByUser !== null ? !sidebarHiddenByUser : teamSidebarVisible);
    const effectiveSidebarOrder =
      sidebarPositionByUser !== null ? sidebarPositionByUser : teamSidebarOrder;

    return {
      id: record.item.id,
      slug: record.item.slug,
      canonicalKey: record.item.canonicalKey,
      title: record.item.title,
      description: record.item.description,
      visibility: record.item.visibility,
      sourceOrigin: record.item.sourceOrigin,
      version: record.item.version,
      iconUrl: record.item.iconUrl,
      homepageUrl: record.item.homepageUrl,
      tags: [...record.item.tags],
      launchUrl: record.manifest.launchUrl,
      adminUrl: record.manifest.adminUrl,
      mcpUrl: record.manifest.mcpUrl,
      authMode: record.manifest.authMode,
      capabilities: [...record.manifest.capabilities],
      approvalStatus: record.manifest.approvalStatus,
      pendingManifest: record.manifest.pendingManifestJson
        ? structuredClone(record.manifest.pendingManifestJson)
        : null,
      sourceRepoId: record.manifest.sourceRepoId,
      sourcePath: record.manifest.sourcePath,
      sourceDisconnected: record.manifest.sourceDisconnected,
      sourceDisconnectedReason: record.manifest.sourceDisconnectedReason,
      sourceCommitSha: record.item.sourceCommitSha,
      sourceLastSyncedAt: record.item.sourceLastSyncedAt?.toISOString() ?? null,
      sourceDiagnostics: record.item.sourceDiagnostics.map((d) => ({ ...d })),
      sourceRepoFullName: sourceMeta?.sourceRepoFullName ?? null,
      sourceWebUrl: sourceMeta?.sourceWebUrl ?? null,
      sourceBranch: sourceMeta?.sourceBranch ?? null,
      sourceConnectionId: sourceMeta?.sourceConnectionId ?? null,
      sourcePublicSlug: sourceMeta?.sourcePublicSlug ?? null,
      teamSidebarVisible,
      teamSidebarOrder,
      sidebarHiddenByUser,
      sidebarPositionByUser,
      effectiveSidebarVisible,
      effectiveSidebarOrder,
      requestedScopes: [...record.manifest.requestedScopes],
      browserPermissions: [...record.manifest.browserPermissions],
      allowedRoleIds: [...record.manifest.allowedGroupIds],
      allowedGroupIds: [...record.manifest.allowedGroupIds],
      installedScopes,
      pinned,
      favorited: favorite !== null,
      favoritePosition: favorite ? favorite.position : null,
      updatedAt: record.item.updatedAt.toISOString(),
    };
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

  private async syncPackageRecords(
    item: CatalogItem,
    manifest: AppManifest,
    files: ReadonlyArray<SkillFileInput> | undefined,
    now: Date,
  ): Promise<void> {
    if (!this.packageRepo) return;

    const body = item.contentBody ?? "";
    const existingSkill = await this.packageRepo.findSkill(item.id, item.slug);
    const hasFiles = files !== undefined && files.length > 0;
    if (existingSkill || body.trim() || hasFiles) {
      let skill: PluginSkill;
      if (existingSkill) {
        existingSkill.update(
          {
            title: item.title,
            description: item.description,
            runtime: item.runtime,
            deliveryHint: "skill",
            contentBody: body,
          },
          now,
        );
        skill = existingSkill;
      } else {
        skill = PluginSkill.create({
          id: crypto.randomUUID(),
          pluginItemId: item.id,
          slug: item.slug,
          title: item.title,
          description: item.description,
          runtime: item.runtime,
          deliveryHint: "skill",
          contentBody: body,
          sortOrder: 0,
          now,
        });
      }
      await this.packageRepo.saveSkill(skill);
      if (files !== undefined) {
        await this.packageRepo.replaceSkillFiles(skill.id, files, now);
      }
    }

    if (manifest.mcpUrl && /^https?:\/\//i.test(manifest.mcpUrl.trim())) {
      const mcpUrl = manifest.mcpUrl.trim();
      const rawTransport =
        typeof item.spec.transport === "string" ? item.spec.transport.trim().toLowerCase() : "http";
      const transport = rawTransport === "sse" ? "sse" : "http";
      const existingMcp = await this.packageRepo.findMcpServer(item.id, "default");
      if (existingMcp) {
        existingMcp.updateConfig({ title: item.title, transport, mcpUrl }, now);
        await this.packageRepo.saveMcpServer(existingMcp);
      } else {
        const created = PluginMcpServer.create({
          id: crypto.randomUUID(),
          pluginItemId: item.id,
          serverKey: "default",
          title: item.title,
          transport,
          mcpUrl,
          now,
        });
        await this.packageRepo.saveMcpServer(created);
      }
    }
  }

  private static assertNoSecretsInSkillBody(body: string): void {
    const findings = scanSecretsInText(body);
    if (findings.length > 0) {
      throw new BusinessException(
        CatalogErrorCode.GOVERNANCE_VIOLATION,
        findings[0]?.message ?? "실물 시크릿 패턴이 감지되었습니다.",
        findings.map((f) => ({ field: "contentBody", message: f.message })),
      );
    }
  }

  private static resolveNextCapabilities(params: {
    requested?: ReadonlyArray<AppCapability>;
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

  private static toDetailView(
    record: AppCatalogRecord,
    installations: ReadonlyArray<AppInstallation>,
    favorite: UserAppFavoriteRecord | null,
    files: CatalogSkillFileSummary[] = [],
    sidebarPref: UserPluginSidebarPrefRecord | null = null,
    sourceMeta: AppSourceMeta | null = null,
  ): AppDetailView {
    return {
      ...AppService.toSummaryView(record, installations, favorite, sidebarPref, sourceMeta),
      screenshots: [...record.item.screenshots],
      allowedOrigins: [...record.manifest.allowedOrigins],
      oauthClientId: record.manifest.oauthClientId,
      contentBody: record.item.contentBody,
      files,
      createdAt: record.item.createdAt.toISOString(),
    };
  }
}

interface AppSourceMeta {
  sourceRepoFullName: string | null;
  sourceWebUrl: string | null;
  sourceBranch: string | null;
  sourceConnectionId: string | null;
  sourcePublicSlug: string | null;
}
