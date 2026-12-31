import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

const proposalKindSchema = z.enum(["create", "update", "supersede"]);
const proposalStatusSchema = z.enum(["pending", "approved", "rejected"]);
const sourceChannelSchema = z.enum(["web", "mcp", "assistant", "system"]);

export class ListProposalsQuery extends createZodDto(
  z.object({
    status: proposalStatusSchema.optional(),
    entityKey: z.string().trim().max(120).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  }),
) {}

export class CreateProposalRequest extends createZodDto(
  z.object({
    entityKey: z.string().trim().min(3).max(120),
    domainGroup: z.string().trim().min(2).max(49),
    kind: proposalKindSchema.default("update"),
    afterPatch: z.record(z.string(), z.unknown()),
    reason: z.string().trim().max(500).default(""),
    sourceChannel: sourceChannelSchema.optional(),
  }),
) {}

export class ApproveProposalRequest extends createZodDto(
  z.object({
    mode: z.enum(["apply", "supersede"]).default("apply"),
    reviewNote: z.string().trim().max(500).optional(),
  }),
) {}

export class RejectProposalRequest extends createZodDto(
  z.object({
    reviewNote: z.string().trim().max(500).optional(),
  }),
) {}
