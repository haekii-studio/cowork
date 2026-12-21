import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

const gitProviderSchema = z.enum(["github", "gitlab", "gitea"]);
const gitAuthMethodSchema = z.enum(["pat", "github_app"]);

export class VerifyGitConnectionRequest extends createZodDto(
  z.object({
    provider: gitProviderSchema,
    authMethod: gitAuthMethodSchema.default("pat"),
    baseUrl: z.string().trim().max(500).optional(),
    token: z.string().trim().min(1).max(2000),
    allowPrivateNetwork: z.boolean().default(false),
  }),
) {}

export class CreateGitConnectionRequest extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(80),
    provider: gitProviderSchema,
    authMethod: gitAuthMethodSchema.default("pat"),
    baseUrl: z.string().trim().max(500).optional(),
    token: z.string().trim().min(1).max(2000),
    allowPrivateNetwork: z.boolean().default(false),
    appId: z.string().trim().max(120).nullable().optional(),
    installationId: z.string().trim().max(120).nullable().optional(),
    pollIntervalSeconds: z.coerce.number().int().min(60).max(86400).default(300),
    enabled: z.boolean().default(true),
  }),
) {}

export class UpdateGitConnectionRequest extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(80).optional(),
    authMethod: gitAuthMethodSchema.optional(),
    baseUrl: z.string().trim().max(500).optional(),
    token: z.string().trim().min(1).max(2000).optional(),
    allowPrivateNetwork: z.boolean().optional(),
    appId: z.string().trim().max(120).nullable().optional(),
    installationId: z.string().trim().max(120).nullable().optional(),
    pollIntervalSeconds: z.coerce.number().int().min(60).max(86400).optional(),
    enabled: z.boolean().optional(),
  }),
) {}

export class BrowseGitReposQuery extends createZodDto(
  z.object({
    q: z.string().trim().max(120).optional(),
    page: z.coerce.number().int().min(1).max(50).default(1),
    perPage: z.coerce.number().int().min(1).max(50).default(30),
  }),
) {}

export class AddGitRepoRequest extends createZodDto(
  z.object({
    repoFullName: z.string().trim().min(3).max(200),
    cloneUrl: z.string().trim().url().max(1000),
    webUrl: z.string().trim().url().max(1000).optional(),
    defaultBranch: z.string().trim().min(1).max(120).default("main"),
    isPrivate: z.boolean().default(true),
    syncImmediately: z.boolean().default(true),
  }),
) {}

export class UpdateGitRepoRequest extends createZodDto(
  z.object({
    defaultBranch: z.string().trim().min(1).max(120).optional(),
    enabled: z.boolean().optional(),
  }),
) {}
