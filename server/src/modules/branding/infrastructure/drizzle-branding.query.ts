import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { workspaceBranding } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { BrandingQuery } from "../application/branding.query";
import type { PublicBrandingView } from "../application/branding.views";
import { WorkspaceBranding, type BrandingAssetSlot } from "../domain/workspace-branding";

@Injectable()
export class DrizzleBrandingQuery implements BrandingQuery {
  private static readonly DEFAULT_URLS = {
    logo: "/brand/default-logo.svg",
    favicon: "/brand/default-favicon.svg",
    appleTouchIcon: "/brand/default-apple-touch-icon.png",
    icon192: "/brand/default-icon-192.png",
    icon512: "/brand/default-icon-512.png",
  } as const;

  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findPublicBranding(fallbackNow: Date): Promise<PublicBrandingView> {
    const rows = await this.tx
      .current()
      .select({
        hostId: workspaceBranding.hostId,
        name: workspaceBranding.name,
        tagline: workspaceBranding.tagline,
        themeColor: workspaceBranding.themeColor,
        logoVersion: workspaceBranding.logoVersion,
        logoFile: workspaceBranding.logoFile,
        updatedAt: workspaceBranding.updatedAt,
      })
      .from(workspaceBranding)
      .where(eq(workspaceBranding.id, WorkspaceBranding.SINGLETON_ID))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return {
        hostId: WorkspaceBranding.FALLBACK_HOST_ID,
        serverVersion: WorkspaceBranding.SERVER_VERSION,
        name: WorkspaceBranding.DEFAULT_NAME,
        tagline: WorkspaceBranding.DEFAULT_TAGLINE,
        themeColor: WorkspaceBranding.DEFAULT_THEME_COLOR,
        hasCustomLogo: false,
        logoVersion: 0,
        logoUrl: DrizzleBrandingQuery.DEFAULT_URLS.logo,
        faviconUrl: DrizzleBrandingQuery.DEFAULT_URLS.favicon,
        appleTouchIconUrl: DrizzleBrandingQuery.DEFAULT_URLS.appleTouchIcon,
        icon192Url: DrizzleBrandingQuery.DEFAULT_URLS.icon192,
        icon512Url: DrizzleBrandingQuery.DEFAULT_URLS.icon512,
        updatedAt: fallbackNow.toISOString(),
      };
    }

    const custom = Boolean(row.logoFile);
    const v = row.logoVersion;
    return {
      hostId: row.hostId,
      serverVersion: WorkspaceBranding.SERVER_VERSION,
      name: row.name,
      tagline: row.tagline,
      themeColor: row.themeColor,
      hasCustomLogo: custom,
      logoVersion: v,
      logoUrl: custom
        ? `/api/v1/branding/assets/logo?v=${v}`
        : DrizzleBrandingQuery.DEFAULT_URLS.logo,
      faviconUrl: custom
        ? `/api/v1/branding/assets/favicon?v=${v}`
        : DrizzleBrandingQuery.DEFAULT_URLS.favicon,
      appleTouchIconUrl: custom
        ? `/api/v1/branding/assets/apple-touch-icon?v=${v}`
        : DrizzleBrandingQuery.DEFAULT_URLS.appleTouchIcon,
      icon192Url: custom
        ? `/api/v1/branding/assets/icon-192?v=${v}`
        : DrizzleBrandingQuery.DEFAULT_URLS.icon192,
      icon512Url: custom
        ? `/api/v1/branding/assets/icon-512?v=${v}`
        : DrizzleBrandingQuery.DEFAULT_URLS.icon512,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async findAssetFilename(slot: BrandingAssetSlot): Promise<string | null> {
    const rows = await this.tx
      .current()
      .select({
        logoFile: workspaceBranding.logoFile,
        faviconFile: workspaceBranding.faviconFile,
        appleTouchIconFile: workspaceBranding.appleTouchIconFile,
        icon192File: workspaceBranding.icon192File,
        icon512File: workspaceBranding.icon512File,
      })
      .from(workspaceBranding)
      .where(eq(workspaceBranding.id, WorkspaceBranding.SINGLETON_ID))
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    switch (slot) {
      case "logo":
        return row.logoFile;
      case "favicon":
        return row.faviconFile;
      case "apple-touch-icon":
        return row.appleTouchIconFile;
      case "icon-192":
        return row.icon192File;
      case "icon-512":
        return row.icon512File;
    }
  }
}
