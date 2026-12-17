import { z } from "zod";
import { createZodDto } from "../../../shared/web/zod-validation";

export class McpAuditLogsQuery extends createZodDto(
  z.object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
    project: z.string().trim().min(1).max(64).optional(),
  }),
) {}

export const projectContextArgSchema = z
  .object({
    project: z.string().min(2).max(64).describe("저장소 루트 .den-project.json의 project 슬러그"),
    markerToken: z
      .string()
      .min(8)
      .describe("저장소 루트 .den-project.json의 markerToken (전역 MCP 연결 시 필수)"),
  })
  .optional()
  .describe("전역 MCP 연결 시 2차 격리 가드용 프로젝트 마커 정보");

export const mcpToolSchemas = {
  denProjectContext: {
    project_context: projectContextArgSchema,
  },
  ontologySearch: {
    q: z.string().trim().max(200).optional().describe("검색어"),
    namespace: z
      .enum(["infra", "secret", "product", "policy", "role", "glossary", "hr"])
      .optional()
      .describe("네임스페이스 필터"),
    status: z.enum(["verified", "inferred", "needs-review"]).optional(),
    limit: z.number().int().min(1).max(50).default(20),
    project_context: projectContextArgSchema,
  },
  ontologyGet: {
    entity_key: z.string().trim().min(3),
    project_context: projectContextArgSchema,
  },
  ontologyImpact: {
    entity_key: z.string().trim().min(3),
    max_depth: z.number().int().min(1).max(10).default(5),
    project_context: projectContextArgSchema,
  },
  catalogSearch: {
    q: z.string().trim().max(200).optional(),
    type: z.enum(["skill", "mcp", "bundle"]).optional(),
    audience: z.enum(["dev", "ops", "docs", "all"]).optional(),
    tags: z.array(z.string()).optional(),
    limit: z.number().int().min(1).max(50).default(20),
    project_context: projectContextArgSchema,
  },
  catalogGetSkill: {
    slug: z.string().trim().min(2).max(64),
    file_path: z
      .string()
      .trim()
      .optional()
      .describe("하위 첨부 파일 상대 경로 (예: references/components.md)"),
    project_context: projectContextArgSchema,
  },
  catalogGetMcpSpec: {
    canonical_key: z.string().trim().min(2).describe("예: mcp.github 또는 github"),
    project_context: projectContextArgSchema,
  },
  ontologyProposeChange: {
    entity_key: z.string().trim().min(3),
    attributes_patch: z.record(z.string(), z.unknown()),
    reason: z.string().trim().min(3).max(500),
    project_context: projectContextArgSchema,
  },
};
