import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq, isNull, ne } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { llmProviders } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { LlmProvider } from "../domain/provider/llm-provider";
import type { LlmProviderRepository } from "../domain/provider/llm-provider.repository";

@Injectable()
export class DrizzleLlmProviderRepository implements LlmProviderRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findById(id: string): Promise<LlmProvider | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(llmProviders)
      .where(and(eq(llmProviders.id, id), isNull(llmProviders.deletedAt)))
      .limit(1);
    const row = rows[0];
    return row ? LlmProvider.reconstitute(row) : null;
  }

  async findDefaultActive(): Promise<LlmProvider | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(llmProviders)
      .where(
        and(
          eq(llmProviders.isDefault, true),
          eq(llmProviders.enabled, true),
          isNull(llmProviders.deletedAt),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? LlmProvider.reconstitute(row) : null;
  }

  async listActive(): Promise<LlmProvider[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(llmProviders)
      .where(isNull(llmProviders.deletedAt))
      .orderBy(desc(llmProviders.isDefault), desc(llmProviders.updatedAt));
    return rows.map((row) => LlmProvider.reconstitute(row));
  }

  async clearDefaultExcept(providerId: string | null, now: Date): Promise<void> {
    const conditions = [eq(llmProviders.isDefault, true), isNull(llmProviders.deletedAt)];
    if (providerId) {
      conditions.push(ne(llmProviders.id, providerId));
    }
    await this.tx
      .current()
      .update(llmProviders)
      .set({ isDefault: false, updatedAt: now })
      .where(and(...conditions));
  }

  async save(provider: LlmProvider): Promise<void> {
    await this.tx
      .current()
      .insert(llmProviders)
      .values({
        id: provider.id,
        name: provider.name,
        providerType: provider.providerType,
        baseUrl: provider.baseUrl,
        defaultModel: provider.defaultModel,
        apiKeyEncrypted: provider.apiKeyEncrypted,
        apiKeyHint: provider.apiKeyHint,
        isDefault: provider.isDefault,
        enabled: provider.enabled,
        createdBy: provider.createdBy,
        createdAt: provider.createdAt,
        updatedAt: provider.updatedAt,
        deletedAt: provider.deletedAt,
      })
      .onConflictDoUpdate({
        target: llmProviders.id,
        set: {
          name: provider.name,
          baseUrl: provider.baseUrl,
          defaultModel: provider.defaultModel,
          apiKeyEncrypted: provider.apiKeyEncrypted,
          apiKeyHint: provider.apiKeyHint,
          isDefault: provider.isDefault,
          enabled: provider.enabled,
          updatedAt: provider.updatedAt,
          deletedAt: provider.deletedAt,
        },
      });
  }
}
