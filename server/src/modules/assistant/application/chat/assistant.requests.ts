import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

const memoryCategorySchema = z.enum(["preference", "fact", "workflow", "project"]);
const equipmentTypeSchema = z.enum(["skill", "mcp"]);

export class UpdateAssistantProfileRequest extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(80).optional(),
    systemInstructions: z.string().trim().max(4000).optional(),
    preferredProviderId: z.string().uuid().nullable().optional(),
    preferredModel: z.string().trim().max(120).nullable().optional(),
  }),
) {}

export class EquipCatalogItemRequest extends createZodDto(
  z.object({
    itemType: equipmentTypeSchema,
    slug: z.string().trim().min(1).max(120),
  }),
) {}

export class CreateMemoryRequest extends createZodDto(
  z.object({
    category: memoryCategorySchema.default("preference"),
    content: z.string().trim().min(1).max(1200),
    importance: z.coerce.number().int().min(1).max(5).default(3),
  }),
) {}

export class CreateThreadRequest extends createZodDto(
  z.object({
    title: z.string().trim().max(120).optional(),
  }),
) {}

export class SendMessageRequest extends createZodDto(
  z.object({
    content: z.string().trim().min(1).max(12000),
  }),
) {}

export class DecideApprovalRequest extends createZodDto(
  z.object({
    decision: z.enum(["approve", "reject"]),
    reason: z.string().trim().max(400).optional(),
  }),
) {}
