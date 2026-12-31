import { z } from "zod";
import { createZodDto } from "../../../../shared/web/zod-validation";

const ruleKindSchema = z.enum([
  "no_raw_secret",
  "required_relation",
  "required_field",
  "orphan_warning",
  "expiring_soon",
]);

export class CreateEntityTypeRequest extends createZodDto(
  z.object({
    slug: z.string().trim().min(2).max(49),
    namespace: z.string().trim().min(2).max(33),
    label: z.string().trim().min(1).max(60),
    keyPrefix: z.string().trim().min(2).max(60),
    icon: z.string().trim().max(80).optional(),
    description: z.string().trim().max(300).optional(),
    requiredFields: z.array(z.string().trim().min(1).max(64)).max(30).optional(),
    optionalFields: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
    defaultTemplate: z.record(z.string(), z.unknown()).optional(),
    invariantCode: z.string().trim().max(64).nullable().optional(),
  }),
) {}

export class UpdateEntityTypeRequest extends createZodDto(
  z.object({
    label: z.string().trim().min(1).max(60).optional(),
    icon: z.string().trim().max(80).optional(),
    description: z.string().trim().max(300).optional(),
    requiredFields: z.array(z.string().trim().min(1).max(64)).max(30).optional(),
    optionalFields: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
    defaultTemplate: z.record(z.string(), z.unknown()).optional(),
  }),
) {}

export class CreateRelationTypeRequest extends createZodDto(
  z.object({
    key: z.string().trim().min(2).max(64),
    label: z.string().trim().min(1).max(40),
    inverseLabel: z.string().trim().min(1).max(40),
    fromTypes: z.array(z.string().trim().min(1).max(49)).max(30).optional(),
    toTypes: z.array(z.string().trim().min(1).max(49)).max(30).optional(),
    description: z.string().trim().max(300).optional(),
  }),
) {}

export class CreateConstraintRequest extends createZodDto(
  z.object({
    code: z.string().trim().min(2).max(64),
    label: z.string().trim().min(1).max(120),
    targetType: z.string().trim().min(1).max(49),
    ruleKind: ruleKindSchema,
    config: z.record(z.string(), z.unknown()).optional(),
    enabled: z.boolean().optional(),
  }),
) {}

export class UpdateConstraintRequest extends createZodDto(
  z.object({
    label: z.string().trim().min(1).max(120).optional(),
    config: z.record(z.string(), z.unknown()).optional(),
    enabled: z.boolean().optional(),
  }),
) {}
