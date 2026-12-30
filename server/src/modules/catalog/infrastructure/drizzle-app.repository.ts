import { Inject, Injectable } from "@nestjs/common";
import { and, asc, desc, eq, isNull, or, sql } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import {
  appInstallations,
  appManifests,
  catalogItems,
  userAppFavorites,
  userPluginSidebarPrefs,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { OAuthScope } from "../../identity";
import { AppInstallation, type AppInstallScope } from "../domain/app/app-installation";
import {
  AppManifest,
  type AppBrowserPermission,
  type AppCapability,
  type PendingAppManifestUpdate,
} from "../domain/app/app-manifest";
import type {
  AppCatalogRecord,
  AppRepository,
  UserAppFavoriteRecord,
  UserPluginSidebarPrefRecord,
} from "../domain/app/app.repository";
import { DrizzleCatalogItemRepository } from "./drizzle-catalog-item.repository";

@Injectable()
export class DrizzleAppRepository implements AppRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findAppBySlug(slug: string): Promise<AppCatalogRecord | null> {
    const normalizedSlug = slug.trim().toLowerCase();
    const rows = await this.tx
      .current()
      .select({
        item: catalogItems,
        manifest: appManifests,
      })
      .from(catalogItems)
      .innerJoin(appManifests, eq(appManifests.catalogItemId, catalogItems.id))
      .where(
        and(
          eq(catalogItems.itemType, "app"),
          eq(catalogItems.slug, normalizedSlug),
          isNull(catalogItems.deletedAt),
        ),
      )
      .limit(1);

    const row = rows[0];
    return row
      ? {
          item: DrizzleCatalogItemRepository.toDomain(row.item),
          manifest: DrizzleAppRepository.toManifest(row.manifest),
        }
      : null;
  }

  async listAllApps(): Promise<AppCatalogRecord[]> {
    const rows = await this.tx
      .current()
      .select({
        item: catalogItems,
        manifest: appManifests,
      })
      .from(catalogItems)
      .innerJoin(appManifests, eq(appManifests.catalogItemId, catalogItems.id))
      .where(and(eq(catalogItems.itemType, "app"), isNull(catalogItems.deletedAt)))
      .orderBy(asc(catalogItems.title));

    return rows.map((row) => ({
      item: DrizzleCatalogItemRepository.toDomain(row.item),
      manifest: DrizzleAppRepository.toManifest(row.manifest),
    }));
  }

  async listAppsBySourceRepoId(sourceRepoId: string): Promise<AppCatalogRecord[]> {
    const rows = await this.tx
      .current()
      .select({
        item: catalogItems,
        manifest: appManifests,
      })
      .from(catalogItems)
      .innerJoin(appManifests, eq(appManifests.catalogItemId, catalogItems.id))
      .where(
        and(
          eq(catalogItems.itemType, "app"),
          eq(appManifests.sourceRepoId, sourceRepoId),
          isNull(catalogItems.deletedAt),
        ),
      );

    return rows.map((row) => ({
      item: DrizzleCatalogItemRepository.toDomain(row.item),
      manifest: DrizzleAppRepository.toManifest(row.manifest),
    }));
  }

  async saveManifest(manifest: AppManifest): Promise<void> {
    const pendingJson = manifest.pendingManifestJson
      ? (structuredClone(manifest.pendingManifestJson) as unknown as Record<string, unknown>)
      : null;

    await this.tx
      .current()
      .insert(appManifests)
      .values({
        catalogItemId: manifest.catalogItemId,
        launchUrl: manifest.launchUrl,
        adminUrl: manifest.adminUrl,
        mcpUrl: manifest.mcpUrl,
        allowedOrigins: [...manifest.allowedOrigins],
        authMode: manifest.authMode,
        oauthClientId: manifest.oauthClientId,
        requestedScopes: [...manifest.requestedScopes],
        browserPermissions: [...manifest.browserPermissions],
        allowedGroupIds: [...manifest.allowedGroupIds],
        allowedRoleIds: [...manifest.allowedGroupIds],
        capabilities: [...manifest.capabilities],
        approvalStatus: manifest.approvalStatus,
        pendingManifestJson: pendingJson,
        sourceRepoId: manifest.sourceRepoId,
        sourcePath: manifest.sourcePath,
        sourceDisconnected: manifest.sourceDisconnected,
        sourceDisconnectedReason: manifest.sourceDisconnectedReason,
        updatedAt: manifest.updatedAt,
      })
      .onConflictDoUpdate({
        target: appManifests.catalogItemId,
        set: {
          launchUrl: manifest.launchUrl,
          adminUrl: manifest.adminUrl,
          mcpUrl: manifest.mcpUrl,
          allowedOrigins: [...manifest.allowedOrigins],
          authMode: manifest.authMode,
          oauthClientId: manifest.oauthClientId,
          requestedScopes: [...manifest.requestedScopes],
          browserPermissions: [...manifest.browserPermissions],
          allowedGroupIds: [...manifest.allowedGroupIds],
          allowedRoleIds: [...manifest.allowedGroupIds],
          capabilities: [...manifest.capabilities],
          approvalStatus: manifest.approvalStatus,
          pendingManifestJson: pendingJson,
          sourceRepoId: manifest.sourceRepoId,
          sourcePath: manifest.sourcePath,
          sourceDisconnected: manifest.sourceDisconnected,
          sourceDisconnectedReason: manifest.sourceDisconnectedReason,
          updatedAt: manifest.updatedAt,
        },
      });
  }

  async listInstallationsForUser(userId: string): Promise<AppInstallation[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(appInstallations)
      .where(
        or(
          eq(appInstallations.scope, "org"),
          and(eq(appInstallations.scope, "personal"), eq(appInstallations.userId, userId)),
        ),
      )
      .orderBy(desc(appInstallations.installedAt));

    return rows.map((row) => DrizzleAppRepository.toInstallation(row));
  }

  async listOrgInstallations(): Promise<AppInstallation[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(appInstallations)
      .where(eq(appInstallations.scope, "org"))
      .orderBy(asc(appInstallations.installedAt));

    return rows.map((row) => DrizzleAppRepository.toInstallation(row));
  }

  async findInstallation(params: {
    catalogItemId: string;
    scope: AppInstallScope;
    userId: string | null;
  }): Promise<AppInstallation | null> {
    const condition =
      params.scope === "org"
        ? and(
            eq(appInstallations.catalogItemId, params.catalogItemId),
            eq(appInstallations.scope, "org"),
          )
        : and(
            eq(appInstallations.catalogItemId, params.catalogItemId),
            eq(appInstallations.scope, "personal"),
            eq(appInstallations.userId, params.userId ?? ""),
          );

    const rows = await this.tx
      .current()
      .select()
      .from(appInstallations)
      .where(condition)
      .limit(1);

    const row = rows[0];
    return row ? DrizzleAppRepository.toInstallation(row) : null;
  }

  async saveInstallation(installation: AppInstallation): Promise<void> {
    await this.tx
      .current()
      .insert(appInstallations)
      .values({
        id: installation.id,
        catalogItemId: installation.catalogItemId,
        scope: installation.scope,
        userId: installation.userId,
        pinned: installation.pinned,
        sidebarVisible: installation.sidebarVisible,
        sidebarOrder: installation.sidebarOrder,
        installedAt: installation.installedAt,
      })
      .onConflictDoUpdate({
        target: appInstallations.id,
        set: {
          pinned: installation.pinned,
          sidebarVisible: installation.sidebarVisible,
          sidebarOrder: installation.sidebarOrder,
        },
      });
  }

  async deleteInstallation(params: {
    catalogItemId: string;
    scope: AppInstallScope;
    userId: string | null;
  }): Promise<boolean> {
    const condition =
      params.scope === "org"
        ? and(
            eq(appInstallations.catalogItemId, params.catalogItemId),
            eq(appInstallations.scope, "org"),
          )
        : and(
            eq(appInstallations.catalogItemId, params.catalogItemId),
            eq(appInstallations.scope, "personal"),
            eq(appInstallations.userId, params.userId ?? ""),
          );

    const deleted = await this.tx
      .current()
      .delete(appInstallations)
      .where(condition)
      .returning({ id: appInstallations.id });

    return deleted.length > 0;
  }

  async listFavoritesForUser(userId: string): Promise<UserAppFavoriteRecord[]> {
    const rows = await this.tx
      .current()
      .select({
        catalogItemId: userAppFavorites.catalogItemId,
        position: userAppFavorites.position,
      })
      .from(userAppFavorites)
      .where(eq(userAppFavorites.userId, userId))
      .orderBy(asc(userAppFavorites.position), asc(userAppFavorites.createdAt));

    return rows;
  }

  async addFavorite(userId: string, catalogItemId: string, now: Date): Promise<void> {
    const maxRow = await this.tx
      .current()
      .select({
        maxPos: sql<number>`COALESCE(MAX(${userAppFavorites.position}), -1)`,
      })
      .from(userAppFavorites)
      .where(eq(userAppFavorites.userId, userId));

    const nextPosition = Number(maxRow[0]?.maxPos ?? -1) + 1;

    await this.tx
      .current()
      .insert(userAppFavorites)
      .values({
        userId,
        catalogItemId,
        position: nextPosition,
        createdAt: now,
      })
      .onConflictDoNothing();
  }

  async removeFavorite(userId: string, catalogItemId: string): Promise<boolean> {
    const deleted = await this.tx
      .current()
      .delete(userAppFavorites)
      .where(
        and(
          eq(userAppFavorites.userId, userId),
          eq(userAppFavorites.catalogItemId, catalogItemId),
        ),
      )
      .returning({ catalogItemId: userAppFavorites.catalogItemId });

    return deleted.length > 0;
  }

  async reorderFavorites(userId: string, catalogItemIds: ReadonlyArray<string>): Promise<void> {
    for (let index = 0; index < catalogItemIds.length; index++) {
      const catalogItemId = catalogItemIds[index]!;
      await this.tx
        .current()
        .update(userAppFavorites)
        .set({ position: index })
        .where(
          and(
            eq(userAppFavorites.userId, userId),
            eq(userAppFavorites.catalogItemId, catalogItemId),
          ),
        );
    }
  }

  async listSidebarPrefsForUser(userId: string): Promise<UserPluginSidebarPrefRecord[]> {
    return this.tx
      .current()
      .select({
        userId: userPluginSidebarPrefs.userId,
        catalogItemId: userPluginSidebarPrefs.catalogItemId,
        hidden: userPluginSidebarPrefs.hidden,
        position: userPluginSidebarPrefs.position,
        updatedAt: userPluginSidebarPrefs.updatedAt,
      })
      .from(userPluginSidebarPrefs)
      .where(eq(userPluginSidebarPrefs.userId, userId));
  }

  async upsertSidebarPrefs(
    userId: string,
    prefs: ReadonlyArray<{
      catalogItemId: string;
      hidden?: boolean | null;
      position?: number | null;
    }>,
    now: Date,
  ): Promise<void> {
    for (const pref of prefs) {
      await this.tx
        .current()
        .insert(userPluginSidebarPrefs)
        .values({
          userId,
          catalogItemId: pref.catalogItemId,
          hidden: pref.hidden !== undefined ? pref.hidden : null,
          position: pref.position !== undefined ? pref.position : null,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [userPluginSidebarPrefs.userId, userPluginSidebarPrefs.catalogItemId],
          set: {
            ...(pref.hidden !== undefined ? { hidden: pref.hidden } : {}),
            ...(pref.position !== undefined ? { position: pref.position } : {}),
            updatedAt: now,
          },
        });
    }
  }

  async deleteSidebarPref(userId: string, catalogItemId: string): Promise<boolean> {
    const deleted = await this.tx
      .current()
      .delete(userPluginSidebarPrefs)
      .where(
        and(
          eq(userPluginSidebarPrefs.userId, userId),
          eq(userPluginSidebarPrefs.catalogItemId, catalogItemId),
        ),
      )
      .returning({ catalogItemId: userPluginSidebarPrefs.catalogItemId });
    return deleted.length > 0;
  }

  async deleteAllSidebarPrefs(userId: string): Promise<void> {
    await this.tx
      .current()
      .delete(userPluginSidebarPrefs)
      .where(eq(userPluginSidebarPrefs.userId, userId));
  }

  private static toManifest(row: typeof appManifests.$inferSelect): AppManifest {
    return AppManifest.reconstitute({
      catalogItemId: row.catalogItemId,
      launchUrl: row.launchUrl,
      adminUrl: row.adminUrl,
      mcpUrl: row.mcpUrl,
      allowedOrigins: row.allowedOrigins ?? [],
      authMode: row.authMode,
      oauthClientId: row.oauthClientId,
      requestedScopes: (row.requestedScopes ?? []) as OAuthScope[],
      browserPermissions: (row.browserPermissions ?? []) as AppBrowserPermission[],
      allowedGroupIds:
        row.allowedRoleIds && row.allowedRoleIds.length > 0
          ? row.allowedRoleIds
          : (row.allowedGroupIds ?? []),
      capabilities: ((row.capabilities ?? ["ui"]) as AppCapability[]),
      approvalStatus: row.approvalStatus ?? "approved",
      pendingManifestJson: DrizzleAppRepository.toPendingManifest(row.pendingManifestJson),
      sourceRepoId: row.sourceRepoId ?? null,
      sourcePath: row.sourcePath ?? null,
      sourceDisconnected: Boolean(row.sourceDisconnected),
      sourceDisconnectedReason: row.sourceDisconnectedReason ?? null,
      updatedAt: row.updatedAt,
    });
  }

  private static toPendingManifest(
    json: Record<string, unknown> | null,
  ): PendingAppManifestUpdate | null {
    if (!json) return null;
    const pending = json as unknown as PendingAppManifestUpdate;
    // 0026 마이그레이션 이전에 저장된 대기 JSON에는 browserPermissions 키가 없습니다.
    return { ...pending, browserPermissions: pending.browserPermissions ?? [] };
  }

  private static toInstallation(row: typeof appInstallations.$inferSelect): AppInstallation {
    return AppInstallation.reconstitute({
      id: row.id,
      catalogItemId: row.catalogItemId,
      scope: row.scope,
      userId: row.userId,
      pinned: row.pinned,
      sidebarVisible: row.sidebarVisible ?? true,
      sidebarOrder: Number(row.sidebarOrder ?? 100),
      installedAt: row.installedAt,
    });
  }
}
