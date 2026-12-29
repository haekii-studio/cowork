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

export class RejectProposalRequest extends createZodDto(
  z.object({
    reviewNote: z.string().trim().min(2).max(500),
  }),
) {}
