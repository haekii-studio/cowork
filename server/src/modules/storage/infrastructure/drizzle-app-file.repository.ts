import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq, isNull } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { appFiles } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { AppFile } from "../domain/app-file";
import type { AppFileRepository } from "../domain/app-file.repository";

@Injectable()
export class DrizzleAppFileRepository implements AppFileRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findActiveById(id: string): Promise<AppFile | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(appFiles)
      .where(and(eq(appFiles.id, id), isNull(appFiles.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? AppFile.reconstitute(row) : null;
  }

  async listActiveByApp(appSlug: string, limit: number): Promise<AppFile[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(appFiles)
      .where(and(eq(appFiles.appSlug, appSlug), isNull(appFiles.deletedAt)))
      .orderBy(desc(appFiles.createdAt))
      .limit(limit);
    return rows.map((row) => AppFile.reconstitute(row));
  }

  async save(file: AppFile): Promise<void> {
    await this.tx
      .current()
      .insert(appFiles)
      .values({
        id: file.id,
        appSlug: file.appSlug,
        ownerUserId: file.ownerUserId,
        fileName: file.fileName,
        blobSha256: file.blobSha256,
        blobId: file.blobId,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        width: file.width,
        height: file.height,
        dominantColor: file.dominantColor,
        hasThumbnail: file.hasThumbnail,
        createdAt: file.createdAt,
        deletedAt: file.deletedAt,
      })
      .onConflictDoUpdate({
        target: appFiles.id,
        set: {
          deletedAt: file.deletedAt,
        },
      });
  }
}
