import { z } from "zod";
import { createZodDto } from "../../../shared/web/zod-validation";

const namespaceSchema = z.enum(["infra", "secret", "product", "policy", "role", "glossary", "hr"]);
const domainGroupSchema = z.enum([
  "domains",
  "accounts",
  "secrets",
  "products",
  "policies",
  "roles",
  "glossary",
  "hr",
]);
const statusSchema = z.enum(["verified", "inferred", "needs-review"]);
const validityFilterSchema = z.enum(["active", "scheduled", "expired", "all"]);
const nullableIsoDateSchema = z.string().trim().max(40).nullable().optional();
const booleanQuerySchema = z
  .union([z.boolean(), z.enum(["true", "false", "1", "0"])])
  .transform((val) => val === true || val === "true" || val === "1")
  .optional();

export class SearchOntologyQuery extends createZodDto(
  z.object({
    q: z.string().trim().max(200).optional(),
    namespace: namespaceSchema.optional(),
    domainGroup: domainGroupSchema.optional(),
    status: statusSchema.optional(),
    pinned: booleanQuerySchema,
    asOf: z.string().trim().max(40).optional(),
    includeExpired: booleanQuerySchema,
    includeScheduled: booleanQuerySchema,
    validity: validityFilterSchema.optional(),
    cursor: z.string().trim().optional(),
    size: z.coerce.number().int().min(1).max(100).default(25),
  }),
) {}

export class PinnedSummaryQuery extends createZodDto(
  z.object({
    asOf: z.string().trim().max(40).optional(),
    limit: z.coerce.number().int().min(1).max(20).default(20),
  }),
) {}

export class ReviewCandidatesQuery extends createZodDto(
  z.object({
    asOf: z.string().trim().max(40).optional(),
    expiringWithinDays: z.coerce.number().int().min(1).max(90).default(14),
  }),
) {}

export class GlobalRevisionsQuery extends createZodDto(
  z.object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
  }),
) {}

export class CreateOntologyRequest extends createZodDto(
  z.object({
    entityKey: z.string().trim().min(3).max(120),
    domainGroup: domainGroupSchema,
    title: z.string().trim().max(200).optional(),
    summary: z.string().trim().max(500).optional(),
    status: statusSchema.optional(),
    pinned: z.boolean().optional(),
    validFrom: nullableIsoDateSchema,
    validTo: nullableIsoDateSchema,
    attributes: z.record(z.string(), z.unknown()),
    reason: z.string().trim().max(500).optional(),
  }),
) {}

export class UpdateOntologyRequest extends createZodDto(
  z.object({
    title: z.string().trim().max(200).optional(),
    summary: z.string().trim().max(500).optional(),
    status: statusSchema.optional(),
    pinned: z.boolean().optional(),
    validFrom: nullableIsoDateSchema,
    validTo: nullableIsoDateSchema,
    attributes: z.record(z.string(), z.unknown()).optional(),
    reason: z.string().trim().max(500).optional(),
  }),
) {}

export class SupersedeOntologyRequest extends createZodDto(
  z.object({
    newEntityKey: z.string().trim().min(3).max(120),
    domainGroup: domainGroupSchema.optional(),
    title: z.string().trim().max(200).optional(),
    summary: z.string().trim().max(500).optional(),
    attributes: z.record(z.string(), z.unknown()),
    effectiveFrom: z.string().trim().max(40).optional(),
    validTo: nullableIsoDateSchema,
    pinned: z.boolean().optional(),
    reason: z.string().trim().max(500).optional(),
  }),
) {}

export class RollbackOntologyRequest extends createZodDto(
  z.object({
    revisionNo: z.number().int().min(1),
    reason: z.string().trim().max(500).optional(),
  }),
) {}

export class ImportYamlRequest extends createZodDto(
  z.object({
    files: z
      .array(
        z.object({
          filename: z.string().trim().min(1).max(200),
          content: z.string().min(1).max(1_000_000),
        }),
      )
      .min(1)
      .max(50),
  }),
) {}
