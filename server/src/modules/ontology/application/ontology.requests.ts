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

export class SearchOntologyQuery extends createZodDto(
  z.object({
    q: z.string().trim().max(200).optional(),
    namespace: namespaceSchema.optional(),
    domainGroup: domainGroupSchema.optional(),
    status: statusSchema.optional(),
    cursor: z.string().trim().optional(),
    size: z.coerce.number().int().min(1).max(100).default(25),
  }),
) {}

export class CreateOntologyRequest extends createZodDto(
  z.object({
    entityKey: z.string().trim().min(3).max(120),
    domainGroup: domainGroupSchema,
    title: z.string().trim().max(200).optional(),
    summary: z.string().trim().max(500).optional(),
    status: statusSchema.default("needs-review"),
    attributes: z.record(z.string(), z.unknown()),
    reason: z.string().trim().max(500).optional(),
  }),
) {}

export class UpdateOntologyRequest extends createZodDto(
  z.object({
    title: z.string().trim().max(200).optional(),
    summary: z.string().trim().max(500).optional(),
    status: statusSchema.optional(),
    attributes: z.record(z.string(), z.unknown()).optional(),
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
