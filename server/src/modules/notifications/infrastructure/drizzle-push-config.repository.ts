import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { workspacePushConfig } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type {
  PushConfigRepository,
  StoredPushConfig,
} from "../domain/push/push-config.repository";

@Injectable()
export class DrizzlePushConfigRepository implements PushConfigRepository {
  private static readonly DEFAULT_ID = "default";

  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findDefault(): Promise<StoredPushConfig | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(workspacePushConfig)
      .where(eq(workspacePushConfig.id, DrizzlePushConfigRepository.DEFAULT_ID))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      vapidPublicKey: row.vapidPublicKey,
      vapidPrivateKeyEncrypted: row.vapidPrivateKeyEncrypted,
      vapidSubject: row.vapidSubject,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  async insertIfAbsent(config: StoredPushConfig): Promise<void> {
    await this.tx
      .current()
      .insert(workspacePushConfig)
      .values({
        id: config.id,
        vapidPublicKey: config.vapidPublicKey,
        vapidPrivateKeyEncrypted: config.vapidPrivateKeyEncrypted,
        vapidSubject: config.vapidSubject,
        createdAt: config.createdAt,
        updatedAt: config.updatedAt,
      })
      // 다중 인스턴스 동시 부팅 시 먼저 저장된 단일 VAPID 키 쌍을 유지합니다.
      .onConflictDoNothing({ target: workspacePushConfig.id });
  }
}
