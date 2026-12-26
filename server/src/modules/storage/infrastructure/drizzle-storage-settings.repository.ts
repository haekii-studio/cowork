import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { workspaceStorageSettings } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { WorkspaceStorageSettings } from "../domain/storage-settings";
import type { StorageSettingsRepository } from "../domain/storage-settings.repository";

@Injectable()
export class DrizzleStorageSettingsRepository implements StorageSettingsRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findSingleton(): Promise<WorkspaceStorageSettings | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(workspaceStorageSettings)
      .where(eq(workspaceStorageSettings.id, WorkspaceStorageSettings.SINGLETON_ID))
      .limit(1);
    const row = rows[0];
    return row ? DrizzleStorageSettingsRepository.toDomain(row) : null;
  }

  async save(settings: WorkspaceStorageSettings): Promise<void> {
    await this.tx
      .current()
      .insert(workspaceStorageSettings)
      .values({
        id: settings.id,
        driver: settings.driver,
        bucket: settings.bucket,
        region: settings.region,
        endpoint: settings.endpoint,
        accessKeyId: settings.accessKeyId,
        secretAccessKeyEncrypted: settings.secretAccessKeyEncrypted,
        publicCdnUrl: settings.publicCdnUrl,
        pathStyle: settings.pathStyle,
        updatedByUserId: settings.updatedByUserId,
        updatedAt: settings.updatedAt,
      })
      .onConflictDoUpdate({
        target: workspaceStorageSettings.id,
        set: {
          driver: settings.driver,
          bucket: settings.bucket,
          region: settings.region,
          endpoint: settings.endpoint,
          accessKeyId: settings.accessKeyId,
          secretAccessKeyEncrypted: settings.secretAccessKeyEncrypted,
          publicCdnUrl: settings.publicCdnUrl,
          pathStyle: settings.pathStyle,
          updatedByUserId: settings.updatedByUserId,
          updatedAt: settings.updatedAt,
        },
      });
  }

  private static toDomain(
    row: typeof workspaceStorageSettings.$inferSelect,
  ): WorkspaceStorageSettings {
    return WorkspaceStorageSettings.reconstitute({
      id: row.id,
      driver: row.driver,
      bucket: row.bucket,
      region: row.region,
      endpoint: row.endpoint,
      accessKeyId: row.accessKeyId,
      secretAccessKeyEncrypted: row.secretAccessKeyEncrypted,
      publicCdnUrl: row.publicCdnUrl,
      pathStyle: row.pathStyle,
      updatedByUserId: row.updatedByUserId,
      updatedAt: row.updatedAt,
    });
  }
}
