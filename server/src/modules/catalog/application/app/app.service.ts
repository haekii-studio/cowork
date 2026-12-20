import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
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
} from "../../domain/app/app.repository";
import { CatalogItem } from "../../domain/item/catalog-item";
import {
  CATALOG_ITEM_REPOSITORY_TOKEN,
  type CatalogItemRepository,
} from "../../domain/item/catalog-item.repository";
import { CatalogErrorCode } from "../catalog.error-code";
import type {
  InstallAppRequest,
  RegisterAppRequest,
  UpdateAppRequest,
} from "./app.requests";
import type {
  AdminAppNavItemView,
  AppDetailView,
  AppSummaryView,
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
  ) {}

  async registerApp(
    principal: AuthPrincipal,
    body: RegisterAppRequest,
  ): Promise<RegisteredAppView> {
    const slug = body.slug.trim().toLowerCase();
    const canonicalKey = CatalogItem.buildCanonicalKey("app", slug);
    const now = this.clock.now();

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
        spec: {
          launchUrl: body.launchUrl,
          adminUrl: body.adminUrl ?? null,
          mcpUrl: body.mcpUrl ?? null,
          authMode: body.authMode,
        },
        contentBody: null,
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
        requestedScopes: body.requestedScopes ?? [],
        allowedGroupIds: body.allowedGroupIds ?? [],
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

      return {
        app: AppService.toDetailView({ item, manifest }, installations),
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

    const result = await this.tx.inWriteTx(async () => {
      const record = await this.appRepo.findAppBySlug(slug);
      if (!record) {
        throw new BusinessException(CatalogErrorCode.APP_NOT_FOUND);
      }

      const previousClientId = record.manifest.oauthClientId;

      record.manifest.update(
        {
          launchUrl: body.launchUrl,
          adminUrl: body.adminUrl,
          mcpUrl: body.mcpUrl,
          allowedOrigins: body.allowedOrigins,
          authMode: body.authMode,
          requestedScopes: body.requestedScopes,
          allowedGroupIds: body.allowedGroupIds,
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
          spec: {
            launchUrl: record.manifest.launchUrl,
            adminUrl: record.manifest.adminUrl,
            mcpUrl: record.manifest.mcpUrl,
            authMode: record.manifest.authMode,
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

      const installations = await this.appRepo.listInstallationsForUser(principal.userId);
      const itemInstalls = installations.filter((i) => i.catalogItemId === record.item.id);

      return {
        app: AppService.toDetailView(record, itemInstalls),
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
        launchUrl: result.app.launchUrl,
      },
    });

    return result;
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
    const userGroupIds = await this.identityFacade.listUserGroupIds(principal.userId);
    const [records, installations] = await this.tx.inReadTx(async () =>
      Promise.all([
        this.appRepo.listAllApps(),
        this.appRepo.listInstallationsForUser(principal.userId),
      ]),
    );

    const installsByItemId = new Map<string, AppInstallation[]>();
    for (const inst of installations) {
      const list = installsByItemId.get(inst.catalogItemId) ?? [];
      list.push(inst);
      installsByItemId.set(inst.catalogItemId, list);
    }

    return records
      .filter((record) => record.manifest.isAccessibleTo(principal.role, userGroupIds))
      .map((record) =>
        AppService.toSummaryView(record, installsByItemId.get(record.item.id) ?? []),
      );
  }

  async getAppLaunchContext(principal: AuthPrincipal, slug: string): Promise<AppDetailView> {
    const userGroupIds = await this.identityFacade.listUserGroupIds(principal.userId);
    const { record, installations } = await this.tx.inReadTx(async () => {
      const found = await this.appRepo.findAppBySlug(slug);
      if (!found) {
        throw new BusinessException(CatalogErrorCode.APP_NOT_FOUND);
      }
      const userInstalls = await this.appRepo.listInstallationsForUser(principal.userId);
      return {
        record: found,
        installations: userInstalls.filter((i) => i.catalogItemId === found.item.id),
      };
    });

    if (!record.manifest.isAccessibleTo(principal.role, userGroupIds)) {
      throw new BusinessException(CatalogErrorCode.APP_ACCESS_DENIED);
    }

    return AppService.toDetailView(record, installations);
  }

  async listAdminNavApps(): Promise<AdminAppNavItemView[]> {
    const [records, orgInstalls] = await this.tx.inReadTx(async () =>
      Promise.all([this.appRepo.listAllApps(), this.appRepo.listOrgInstallations()]),
    );

    const orgInstalledIds = new Set(orgInstalls.map((i) => i.catalogItemId));

    return records
      .filter(
        (record) =>
          Boolean(record.manifest.adminUrl) && orgInstalledIds.has(record.item.id),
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

    const userGroupIds = await this.identityFacade.listUserGroupIds(principal.userId);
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

      const installs = await this.appRepo.listInstallationsForUser(principal.userId);
      return AppService.toDetailView(
        record,
        installs.filter((i) => i.catalogItemId === record.item.id),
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

  private static toSummaryView(
    record: AppCatalogRecord,
    installations: ReadonlyArray<AppInstallation>,
  ): AppSummaryView {
    const installedScopes = Array.from(new Set(installations.map((i) => i.scope)));
    const pinned = installations.some((i) => i.pinned);

    return {
      id: record.item.id,
      slug: record.item.slug,
      canonicalKey: record.item.canonicalKey,
      title: record.item.title,
      description: record.item.description,
      visibility: record.item.visibility,
      version: record.item.version,
      iconUrl: record.item.iconUrl,
      homepageUrl: record.item.homepageUrl,
      tags: [...record.item.tags],
      launchUrl: record.manifest.launchUrl,
      adminUrl: record.manifest.adminUrl,
      mcpUrl: record.manifest.mcpUrl,
      authMode: record.manifest.authMode,
      requestedScopes: [...record.manifest.requestedScopes],
      allowedGroupIds: [...record.manifest.allowedGroupIds],
      installedScopes,
      pinned,
      updatedAt: record.item.updatedAt.toISOString(),
    };
  }

  private static toDetailView(
    record: AppCatalogRecord,
    installations: ReadonlyArray<AppInstallation>,
  ): AppDetailView {
    return {
      ...AppService.toSummaryView(record, installations),
      screenshots: [...record.item.screenshots],
      allowedOrigins: [...record.manifest.allowedOrigins],
      oauthClientId: record.manifest.oauthClientId,
      createdAt: record.item.createdAt.toISOString(),
    };
  }
}
