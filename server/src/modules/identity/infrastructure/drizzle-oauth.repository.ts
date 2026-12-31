import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import { oauthClients, oauthGrants, oauthTokens } from "../../../shared/persistence/schema";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { OAuthClient } from "../domain/oauth/oauth-client";
import { OAuthGrant } from "../domain/oauth/oauth-grant";
import { OAuthToken } from "../domain/oauth/oauth-token";
import type { OAuthRepository } from "../domain/oauth/oauth.repository";
import type { OAuthScope } from "../identity.facade";

@Injectable()
export class DrizzleOAuthRepository implements OAuthRepository {
  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async findClientByClientId(clientId: string): Promise<OAuthClient | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(oauthClients)
      .where(eq(oauthClients.clientId, clientId))
      .limit(1);
    const row = rows[0];
    return row ? this.toClient(row) : null;
  }

  async findClientsByClientIds(clientIds: ReadonlyArray<string>): Promise<OAuthClient[]> {
    const unique = Array.from(new Set(clientIds.filter(Boolean)));
    if (unique.length === 0) return [];
    const rows = await this.tx
      .current()
      .select()
      .from(oauthClients)
      .where(inArray(oauthClients.clientId, unique));
    return rows.map((row) => this.toClient(row));
  }

  async findClientByAppSlug(appSlug: string): Promise<OAuthClient | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(oauthClients)
      .where(eq(oauthClients.appSlug, appSlug.trim().toLowerCase()))
      .limit(1);
    const row = rows[0];
    return row ? this.toClient(row) : null;
  }

  async saveClient(client: OAuthClient): Promise<void> {
    await this.tx
      .current()
      .insert(oauthClients)
      .values({
        id: client.id,
        clientId: client.clientId,
        clientSecretHash: client.clientSecretHash,
        appSlug: client.appSlug,
        name: client.name,
        redirectUris: [...client.redirectUris],
        allowedOrigins: [...client.allowedOrigins],
        allowedScopes: [...client.allowedScopes],
        tokenEndpointAuthMethod: client.tokenEndpointAuthMethod,
        isDynamic: client.isDynamic,
        isActive: client.isActive,
        createdAt: client.createdAt,
        updatedAt: client.updatedAt,
      })
      .onConflictDoUpdate({
        target: oauthClients.id,
        set: {
          name: client.name,
          redirectUris: [...client.redirectUris],
          allowedOrigins: [...client.allowedOrigins],
          allowedScopes: [...client.allowedScopes],
          tokenEndpointAuthMethod: client.tokenEndpointAuthMethod,
          isDynamic: client.isDynamic,
          isActive: client.isActive,
          updatedAt: client.updatedAt,
        },
      });
  }

  async findActiveGrant(userId: string, clientId: string): Promise<OAuthGrant | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(oauthGrants)
      .where(
        and(
          eq(oauthGrants.userId, userId),
          eq(oauthGrants.clientId, clientId),
          isNull(oauthGrants.revokedAt),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? this.toGrant(row) : null;
  }

  async findGrantById(grantId: string): Promise<OAuthGrant | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(oauthGrants)
      .where(eq(oauthGrants.id, grantId))
      .limit(1);
    const row = rows[0];
    return row ? this.toGrant(row) : null;
  }

  async listActiveGrantsByUserId(userId: string): Promise<OAuthGrant[]> {
    const rows = await this.tx
      .current()
      .select()
      .from(oauthGrants)
      .where(and(eq(oauthGrants.userId, userId), isNull(oauthGrants.revokedAt)))
      .orderBy(desc(oauthGrants.updatedAt));
    return rows.map((row) => this.toGrant(row));
  }

  async saveGrant(grant: OAuthGrant): Promise<void> {
    await this.tx
      .current()
      .insert(oauthGrants)
      .values({
        id: grant.id,
        userId: grant.userId,
        clientId: grant.clientId,
        approvedScopes: [...grant.approvedScopes],
        allowedProjectIds: grant.allowedProjectIds ? [...grant.allowedProjectIds] : null,
        createdAt: grant.createdAt,
        updatedAt: grant.updatedAt,
        revokedAt: grant.revokedAt,
      })
      .onConflictDoUpdate({
        target: oauthGrants.id,
        set: {
          approvedScopes: [...grant.approvedScopes],
          allowedProjectIds: grant.allowedProjectIds ? [...grant.allowedProjectIds] : null,
          updatedAt: grant.updatedAt,
          revokedAt: grant.revokedAt,
        },
      });
  }

  async findTokenByHash(tokenHash: string): Promise<OAuthToken | null> {
    const rows = await this.tx
      .current()
      .select()
      .from(oauthTokens)
      .where(eq(oauthTokens.tokenHash, tokenHash))
      .limit(1);
    const row = rows[0];
    return row ? this.toToken(row) : null;
  }

  async saveToken(token: OAuthToken): Promise<void> {
    await this.tx
      .current()
      .insert(oauthTokens)
      .values({
        id: token.id,
        grantId: token.grantId,
        tokenType: token.tokenType,
        tokenHash: token.tokenHash,
        scopes: [...token.scopes],
        pkceChallenge: token.pkceChallenge,
        pkceMethod: token.pkceMethod,
        redirectUri: token.redirectUri,
        expiresAt: token.expiresAt,
        usedAt: token.usedAt,
        revokedAt: token.revokedAt,
        createdAt: token.createdAt,
      })
      .onConflictDoUpdate({
        target: oauthTokens.id,
        set: {
          usedAt: token.usedAt,
          revokedAt: token.revokedAt,
        },
      });
  }

  async revokeTokensByGrantId(grantId: string, now: Date): Promise<void> {
    await this.tx
      .current()
      .update(oauthTokens)
      .set({ revokedAt: now })
      .where(and(eq(oauthTokens.grantId, grantId), isNull(oauthTokens.revokedAt)));
  }

  async revokeAllByUserId(userId: string, now: Date): Promise<void> {
    const grants = await this.tx
      .current()
      .select({ id: oauthGrants.id })
      .from(oauthGrants)
      .where(and(eq(oauthGrants.userId, userId), isNull(oauthGrants.revokedAt)));
    if (grants.length === 0) return;
    const grantIds = grants.map((g) => g.id);
    await this.tx
      .current()
      .update(oauthGrants)
      .set({ revokedAt: now, updatedAt: now })
      .where(inArray(oauthGrants.id, grantIds));
    await this.tx
      .current()
      .update(oauthTokens)
      .set({ revokedAt: now })
      .where(and(inArray(oauthTokens.grantId, grantIds), isNull(oauthTokens.revokedAt)));
  }

  private toClient(row: typeof oauthClients.$inferSelect): OAuthClient {
    return OAuthClient.reconstitute({
      ...row,
      allowedScopes: row.allowedScopes as OAuthScope[],
      tokenEndpointAuthMethod: row.tokenEndpointAuthMethod,
      isDynamic: row.isDynamic,
    });
  }

  private toGrant(row: typeof oauthGrants.$inferSelect): OAuthGrant {
    return OAuthGrant.reconstitute({
      ...row,
      approvedScopes: row.approvedScopes as OAuthScope[],
      allowedProjectIds: row.allowedProjectIds ?? null,
    });
  }

  private toToken(row: typeof oauthTokens.$inferSelect): OAuthToken {
    return OAuthToken.reconstitute({
      ...row,
      scopes: row.scopes as OAuthScope[],
    });
  }
}
