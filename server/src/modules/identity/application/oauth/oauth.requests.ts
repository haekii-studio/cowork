import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

export const oauthScopeSchema = z.enum([
  "identity:read",
  "org:read",
  "notifications:write",
  "calendar:write",
  "files:read",
  "files:write",
  "ontology:read",
  "ontology:propose",
  "ontology:write",
  "projects:write",
  "catalog:read",
  "catalog:write",
  "mcp:read",
]);

export class OAuthAuthorizeDecideRequest extends createZodDto(
  z.object({
    clientId: z.string().trim().min(4).max(120),
    scopes: z.array(oauthScopeSchema).min(1).max(15),
    codeChallenge: z.string().trim().min(43).max(128),
    codeChallengeMethod: z.literal("S256").default("S256"),
    redirectUri: z.string().trim().min(1).max(500).optional(),
    resource: z.string().trim().max(500).optional(),
    allowedProjectIds: z.array(z.string().uuid()).nullable().optional(),
    approve: z.boolean().default(false),
  }),
) {}

export class OAuthTokenRequest extends createZodDto(
  z.object({
    grant_type: z.enum(["authorization_code", "refresh_token"]),
    client_id: z.string().trim().min(1).max(120).optional(),
    client_secret: z.string().trim().optional(),
    code: z.string().trim().optional(),
    code_verifier: z.string().trim().optional(),
    redirect_uri: z.string().trim().optional(),
    refresh_token: z.string().trim().optional(),
    resource: z.string().trim().max(500).optional(),
  }),
) {}

export class OAuthRevokeRequest extends createZodDto(
  z.object({
    token: z.string().trim().min(8),
  }),
) {}

export class OAuthDynamicClientRegisterRequest extends createZodDto(
  z.object({
    client_name: z.string().trim().min(1).max(120).default("MCP Client"),
    redirect_uris: z.array(z.string().trim().min(1).max(500)).min(1).max(20),
    grant_types: z.array(z.string().trim()).optional(),
    response_types: z.array(z.string().trim()).optional(),
    token_endpoint_auth_method: z
      .enum(["none", "client_secret_post", "client_secret_basic"])
      .default("none"),
    scope: z.string().trim().max(500).optional(),
  }),
) {}
