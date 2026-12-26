import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

export class UpdateMessagingPolicyRequest extends createZodDto(
  z.object({
    defaultChannelIds: z.array(z.string().uuid()).max(50).optional(),
    editWindowHours: z.coerce.number().int().min(0).max(720).optional(),
    maxAttachmentMb: z.coerce.number().int().min(1).max(500).optional(),
    linkPreviewEnabled: z.boolean().optional(),
    approvalRoles: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    monthlyBudgetUsd: z.coerce.number().int().min(10).max(10_000).optional(),
    allowModelOverride: z.boolean().optional(),
  }),
) {}
