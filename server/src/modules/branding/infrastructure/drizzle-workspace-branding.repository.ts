import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { DRIZZLE_DB_TOKEN, type DrizzleDb } from "../../../shared/persistence/database.tokens";
import { workspaceBranding } from "../../../shared/persistence/schema";
import { WorkspaceBranding } from "../domain/workspace-branding";
import type { WorkspaceBrandingRepository } from "../domain/workspace-branding.repository";

@Injectable()
export class DrizzleWorkspaceBrandingRepository implements WorkspaceBrandingRepository {
  constructor(@Inject(DRIZZLE_DB_TOKEN) private readonly db: DrizzleDb) {}

  async findDefault(): Promise<WorkspaceBranding | null> {
    const rows = await this.db
      .select()
      .from(workspaceBranding)
      .where(eq(workspaceBranding.id, WorkspaceBranding.SINGLETON_ID))
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    return WorkspaceBranding.reconstitute({
      id: row.id,
      name: row.name,
      tagline: row.tagline,
      themeColor: row.themeColor,
      logoVersion: row.logoVersion,
      logoFile: row.logoFile,
      faviconFile: row.faviconFile,
      appleTouchIconFile: row.appleTouchIconFile,
      icon192File: row.icon192File,
      icon512File: row.icon512File,
      updatedByUserId: row.updatedByUserId,
      updatedAt: row.updatedAt,
    });
  }

  async save(branding: WorkspaceBranding): Promise<void> {
    await this.db
      .insert(workspaceBranding)
      .values({
        id: branding.id,
        name: branding.name,
        tagline: branding.tagline,
        themeColor: branding.themeColor,
        logoVersion: branding.logoVersion,
        logoFile: branding.logoFile,
        faviconFile: branding.faviconFile,
        appleTouchIconFile: branding.appleTouchIconFile,
        icon192File: branding.icon192File,
        icon512File: branding.icon512File,
        updatedByUserId: branding.updatedByUserId,
        updatedAt: branding.updatedAt,
      })
      .onConflictDoUpdate({
        target: workspaceBranding.id,
        set: {
          name: branding.name,
          tagline: branding.tagline,
          themeColor: branding.themeColor,
          logoVersion: branding.logoVersion,
          logoFile: branding.logoFile,
          faviconFile: branding.faviconFile,
          appleTouchIconFile: branding.appleTouchIconFile,
          icon192File: branding.icon192File,
          icon512File: branding.icon512File,
          updatedByUserId: branding.updatedByUserId,
          updatedAt: branding.updatedAt,
        },
      });
  }
}
