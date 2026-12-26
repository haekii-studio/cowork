import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

export const oauthScopeSchema = z.enum([
  "identity:read",
  "org:read",
  "notifications:write",
  "files:read",
  "files:write",
  "ontology:read",
]);

export class OAuthAuthorizeDecideRequest extends createZodDto(
  z.object({
    clientId: z.string().trim().min(4).max(120),
    scopes: z.array(oauthScopeSchema).min(1).max(10),
    codeChallenge: z.string().trim().min(43).max(128),
    codeChallengeMethod: z.literal("S256").default("S256"),
    redirectUri: z.string().trim().url().optional(),
    approve: z.boolean().default(false),
  }),
) {}

export class OAuthTokenRequest extends createZodDto(
  z.object({
    grant_type: z.enum(["authorization_code", "refresh_token"]),
    client_id: z.string().trim().min(4).max(120),
    client_secret: z.string().trim().optional(),
    code: z.string().trim().optional(),
    code_verifier: z.string().trim().optional(),
    redirect_uri: z.string().trim().optional(),
    refresh_token: z.string().trim().optional(),
  }),
) {}

export class OAuthRevokeRequest extends createZodDto(
  z.object({
    token: z.string().trim().min(8),
  }),
) {}
