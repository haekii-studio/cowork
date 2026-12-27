import type { OAuthClient } from "./oauth-client";
import type { OAuthGrant } from "./oauth-grant";
import type { OAuthToken } from "./oauth-token";

export interface OAuthRepository {
  findClientByClientId(clientId: string): Promise<OAuthClient | null>;
  findClientsByClientIds(clientIds: ReadonlyArray<string>): Promise<OAuthClient[]>;
  findClientByAppSlug(appSlug: string): Promise<OAuthClient | null>;
  saveClient(client: OAuthClient): Promise<void>;

  findActiveGrant(userId: string, clientId: string): Promise<OAuthGrant | null>;
  findGrantById(grantId: string): Promise<OAuthGrant | null>;
  listActiveGrantsByUserId(userId: string): Promise<OAuthGrant[]>;
  saveGrant(grant: OAuthGrant): Promise<void>;

  findTokenByHash(tokenHash: string): Promise<OAuthToken | null>;
  saveToken(token: OAuthToken): Promise<void>;
  revokeTokensByGrantId(grantId: string, now: Date): Promise<void>;
  revokeAllByUserId(userId: string, now: Date): Promise<void>;
}

export const OAUTH_REPOSITORY_TOKEN = Symbol("OAUTH_REPOSITORY");
