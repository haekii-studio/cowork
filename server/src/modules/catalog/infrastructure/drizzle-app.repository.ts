import { Inject, Injectable } from "@nestjs/common";
import { and, asc, desc, eq, isNull, or } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import {
  appInstallations,
  appManifests,
  catalogItems,
} from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { OAuthScope } from "../../identity";
import { AppInstallation, type AppInstallScope } from "../domain/app/app-installation";
import { AppManifest } from "../domain/app/app-manifest";
import type { AppCatalogRecord, AppRepository } from "../domain/app/app.repository";
import { CatalogItem } from "../domain/item/catalog-item";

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
          item: CatalogItem.reconstitute(row.item),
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
      item: CatalogItem.reconstitute(row.item),
      manifest: DrizzleAppRepository.toManifest(row.manifest),
    }));
  }

  async saveManifest(manifest: AppManifest): Promise<void> {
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
        allowedGroupIds: [...manifest.allowedGroupIds],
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
          allowedGroupIds: [...manifest.allowedGroupIds],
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
        installedAt: installation.installedAt,
      })
      .onConflictDoUpdate({
        target: appInstallations.id,
        set: {
          pinned: installation.pinned,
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
      allowedGroupIds: row.allowedGroupIds ?? [],
      updatedAt: row.updatedAt,
    });
  }

  private static toInstallation(row: typeof appInstallations.$inferSelect): AppInstallation {
    return AppInstallation.reconstitute({
      id: row.id,
      catalogItemId: row.catalogItemId,
      scope: row.scope,
      userId: row.userId,
      pinned: row.pinned,
      installedAt: row.installedAt,
    });
  }
}
