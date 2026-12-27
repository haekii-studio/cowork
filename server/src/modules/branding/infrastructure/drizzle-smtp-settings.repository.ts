import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { workspaceSmtpSettings } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { WorkspaceSmtpSettings } from "../domain/smtp-settings";
import type { SmtpSettingsRepository } from "../domain/smtp-settings.repository";

@Injectable()
export class DrizzleSmtpSettingsRepository implements SmtpSettingsRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findSingleton(): Promise<WorkspaceSmtpSettings | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(workspaceSmtpSettings)
      .where(eq(workspaceSmtpSettings.id, WorkspaceSmtpSettings.SINGLETON_ID))
      .limit(1);
    const row = rows[0];
    return row ? DrizzleSmtpSettingsRepository.toDomain(row) : null;
  }

  async save(settings: WorkspaceSmtpSettings): Promise<void> {
    await this.tx
      .current()
      .insert(workspaceSmtpSettings)
      .values({
        id: settings.id,
        enabled: settings.enabled,
        requireEmailMfa: settings.requireEmailMfa,
        host: settings.host,
        port: settings.port,
        secure: settings.secure,
        username: settings.username,
        passwordEncrypted: settings.passwordEncrypted,
        passwordHint: settings.passwordHint,
        fromAddress: settings.fromAddress,
        updatedByUserId: settings.updatedByUserId,
        updatedAt: settings.updatedAt,
      })
      .onConflictDoUpdate({
        target: workspaceSmtpSettings.id,
        set: {
          enabled: settings.enabled,
          requireEmailMfa: settings.requireEmailMfa,
          host: settings.host,
          port: settings.port,
          secure: settings.secure,
          username: settings.username,
          passwordEncrypted: settings.passwordEncrypted,
          passwordHint: settings.passwordHint,
          fromAddress: settings.fromAddress,
          updatedByUserId: settings.updatedByUserId,
          updatedAt: settings.updatedAt,
        },
      });
  }

  private static toDomain(row: typeof workspaceSmtpSettings.$inferSelect): WorkspaceSmtpSettings {
    return WorkspaceSmtpSettings.reconstitute({
      id: row.id,
      enabled: row.enabled,
      requireEmailMfa: row.requireEmailMfa,
      host: row.host,
      port: row.port,
      secure: row.secure,
      username: row.username,
      passwordEncrypted: row.passwordEncrypted,
      passwordHint: row.passwordHint,
      fromAddress: row.fromAddress,
      updatedByUserId: row.updatedByUserId,
      updatedAt: row.updatedAt,
    });
  }
}
