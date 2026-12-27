import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { workspaceBranding } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { WorkspaceBranding } from "../domain/workspace-branding";
import type { WorkspaceBrandingRepository } from "../domain/workspace-branding.repository";

@Injectable()
export class DrizzleWorkspaceBrandingRepository implements WorkspaceBrandingRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findDefault(): Promise<WorkspaceBranding | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(workspaceBranding)
      .where(eq(workspaceBranding.id, WorkspaceBranding.SINGLETON_ID))
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    return WorkspaceBranding.reconstitute({
      id: row.id,
      hostId: row.hostId,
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
    await this.tx
      .current()
      .insert(workspaceBranding)
      .values({
        id: branding.id,
        hostId: branding.hostId,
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
