import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";
import { catalogRuntimeSchema, incomingSkillFileSchema } from "../item/catalog-item.requests";

export class PublishRevisionRequest extends createZodDto(
  z.object({
    version: z.string().trim().min(1).max(32),
    changelog: z.string().trim().max(1000).default(""),
    title: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().min(1).max(500).optional(),
    visibility: z.enum(["public", "org_private"]).optional(),
    audience: z.enum(["dev", "ops", "docs", "all"]).optional(),
    runtime: catalogRuntimeSchema.optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    iconUrl: z.string().trim().url().nullable().optional(),
    homepageUrl: z.string().trim().url().nullable().optional(),
    spec: z.record(z.string(), z.unknown()).optional(),
    contentBody: z.string().nullable().optional(),
    files: z.array(incomingSkillFileSchema).max(200).optional(),
    status: z.enum(["verified", "inferred", "needs-review"]).optional(),
  }),
) {}

export class ListProposalsQuery extends createZodDto(
  z.object({
    status: z.enum(["pending", "approved", "rejected"]).optional(),
  }),
) {}

export class CreateProposalRequest extends createZodDto(
  z.object({
    canonicalKey: z.string().trim().min(3).max(80),
    sourceProjectId: z.string().uuid().nullable().optional(),
    baseVersion: z.string().trim().min(1).max(32),
    proposedContentBody: z.string().nullable().optional(),
    proposedFiles: z.array(incomingSkillFileSchema).max(200).optional(),
    summary: z.string().trim().min(3).max(500),
  }),
) {}

export class ApproveProposalRequest extends createZodDto(
  z.object({
    newVersion: z.string().trim().min(1).max(32),
    reviewNote: z.string().trim().max(500).optional(),
  }),
) {}

export const revisionTargetSchema = z.string().trim().min(1).max(32);

export class RollbackCatalogRevisionRequest extends createZodDto(
  z
    .object({
      newVersion: z.string().trim().min(1).max(32).optional(),
      changelog: z.string().trim().max(1000).optional(),
    })
    .default({}),
) {}

export class RecommendContextRequest extends createZodDto(
  z
    .object({
      stacks: z.array(z.string().trim().min(1)).max(30).optional(),
      files: z.array(z.string().trim().min(1)).max(50).optional(),
      keywords: z.array(z.string().trim().min(1)).max(30).optional(),
      existingKeys: z.array(z.string().trim().min(1)).max(100).optional(),
    })
    .default({}),
) {}

export class PullContextRequest extends createZodDto(
  z.object({
    canonicalKeys: z.array(z.string().trim().min(3).max(80)).min(1).max(30),
  }),
) {}

export class CheckDriftRequest extends createZodDto(
  z.object({
    items: z
      .array(
        z.object({
          canonicalKey: z.string().trim().min(3).max(80),
          version: z.string().trim().min(1).max(32),
          baseHash: z.string().trim().min(8),
          observedHash: z.string().trim().nullable().optional(),
          mode: z.enum(["tracked", "frozen"]).optional(),
          targetPath: z.string().trim().optional(),
        }),
      )
      .max(100),
  }),
) {}

export class FreezeContextRequest extends createZodDto(
  z.object({
    canonicalKey: z.string().trim().min(3).max(80),
    reason: z.string().trim().max(300).optional(),
    unfreeze: z.boolean().optional(),
  }),
) {}

export class RejectProposalRequest extends createZodDto(
  z.object({
    reviewNote: z.string().trim().min(2).max(500),
  }),
) {}
