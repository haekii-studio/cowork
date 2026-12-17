import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { personalAccessTokens } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import type { PatScope } from "../identity.facade";
import { PersonalAccessToken } from "../domain/token/personal-access-token";
import type { PatRepository } from "../domain/token/pat.repository";

@Injectable()
export class DrizzlePatRepository implements PatRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findById(id: string): Promise<PersonalAccessToken | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(personalAccessTokens)
      .where(eq(personalAccessTokens.id, id))
      .limit(1);
    const row = rows[0];
    return row
      ? PersonalAccessToken.reconstitute({ ...row, scopes: row.scopes as PatScope[] })
      : null;
  }

  async findByTokenHash(tokenHash: string): Promise<PersonalAccessToken | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(personalAccessTokens)
      .where(eq(personalAccessTokens.tokenHash, tokenHash))
      .limit(1);
    const row = rows[0];
    return row
      ? PersonalAccessToken.reconstitute({ ...row, scopes: row.scopes as PatScope[] })
      : null;
  }

  async save(token: PersonalAccessToken): Promise<void> {
    await this.tx
      .current()
      .insert(personalAccessTokens)
      .values({
        id: token.id,
        userId: token.userId,
        name: token.name,
        tokenPrefix: token.tokenPrefix,
        tokenHash: token.tokenHash,
        scopes: [...token.scopes],
        allowedProjectIds: token.allowedProjectIds ? [...token.allowedProjectIds] : null,
        expiresAt: token.expiresAt,
        lastUsedAt: token.lastUsedAt,
        revokedAt: token.revokedAt,
        createdAt: token.createdAt,
      })
      .onConflictDoUpdate({
        target: personalAccessTokens.id,
        set: {
          name: token.name,
          scopes: [...token.scopes],
          allowedProjectIds: token.allowedProjectIds ? [...token.allowedProjectIds] : null,
          expiresAt: token.expiresAt,
          lastUsedAt: token.lastUsedAt,
          revokedAt: token.revokedAt,
        },
      });
  }

  async touchLastUsedAt(id: string, usedAt: Date): Promise<void> {
    await this.tx
      .current()
      .update(personalAccessTokens)
      .set({ lastUsedAt: usedAt })
      .where(eq(personalAccessTokens.id, id));
  }
}
