import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

const providerTypeSchema = z.enum(["openai", "anthropic", "google", "openai_compatible"]);

export class CreateLlmProviderRequest extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(80),
    providerType: providerTypeSchema,
    baseUrl: z.string().trim().max(500).nullable().optional(),
    defaultModel: z.string().trim().min(1).max(120),
    apiKey: z.string().trim().min(1).max(500),
    isDefault: z.boolean().optional(),
    enabled: z.boolean().optional(),
  }),
) {}

export class UpdateLlmProviderRequest extends createZodDto(
  z.object({
    name: z.string().trim().min(1).max(80).optional(),
    baseUrl: z.string().trim().max(500).nullable().optional(),
    defaultModel: z.string().trim().min(1).max(120).optional(),
    apiKey: z.string().trim().min(1).max(500).optional(),
    isDefault: z.boolean().optional(),
    enabled: z.boolean().optional(),
  }),
) {}

export class DiscoverLlmModelsRequest extends createZodDto(
  z.object({
    providerType: providerTypeSchema,
    apiKey: z.string().trim().min(1).max(500),
    baseUrl: z.string().trim().max(500).nullable().optional(),
  }),
) {}
