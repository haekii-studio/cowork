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
    project: z
      .string()
      .min(2)
      .max(64)
      .describe(
        "저장소 .fellow-project.json 또는 .agents/context.lock.json (하위 호환 .cowork-project.json · .den-project.json)의 비비밀 project 슬러그",
      ),
    markerToken: z
      .string()
      .optional()
      .describe("(deprecated, 무시됨) 기존 클라이언트 호환용 선택 필드"),
  })
  .optional()
  .describe("전역 MCP 연결 시 2차 격리 가드용 비비밀 프로젝트 폴더 표식 정보");

const ontologyDomainGroupSchema = z
  .string()
  .trim()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9_-]*$/)
  .describe("도메인 그룹 슬러그 (TBox 유형 사전 기준, 예: hosts, services, domains, products, policies 또는 사용자 정의 유형)");

export const mcpToolSchemas = {
  fellowInitProject: {
    slug: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .describe("프로젝트 슬러그 (예: my-app, 소문자 영숫자와 하이픈)"),
    name: z.string().trim().min(1).max(120).describe("프로젝트 표시 이름"),
    repo_slug: z
      .string()
      .trim()
      .max(160)
      .optional()
      .describe("Git 저장소 식별자 (예: org-name/my-app)"),
    visibility: z
      .enum(["private", "internal", "public"])
      .optional()
      .describe("프로젝트 공개 범위 (기본 private)"),
    stacks: z
      .array(z.string().trim().min(1))
      .max(30)
      .optional()
      .describe("감지된 프레임워크·언어 목록 (예: nestjs, react, typescript)"),
    files: z
      .array(z.string().trim().min(1))
      .max(50)
      .optional()
      .describe("주요 파일·폴더 경로 신호 (예: server/package.json, web/vite.config.ts)"),
    keywords: z.array(z.string().trim().min(1)).max(30).optional().describe("추가 작업 키워드"),
  },
  fellowProjectContext: {
    project_context: projectContextArgSchema,
  },
  ontologySearch: {
    q: z.string().trim().max(200).optional().describe("검색어"),
    namespace: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .optional()
      .describe("네임스페이스 필터 (예: infra, service, secret, product, policy, role, glossary, hr, vendor 등)"),
    domain_group: ontologyDomainGroupSchema.optional().describe("TBox 도메인 그룹 슬러그 필터"),
    status: z.enum(["verified", "inferred", "needs-review"]).optional(),
    pinned: z.boolean().optional().describe("핵심(pinned) 항목만 필터링"),
    as_of: z.string().trim().max(40).optional().describe("기준 시점(ISO 8601, 생략 시 현재)"),
    include_expired: z.boolean().optional().describe("만료된 과거 기록 포함 여부 (기본 false)"),
    include_scheduled: z.boolean().optional().describe("미래 예약 항목 포함 여부 (기본 false)"),
    validity: z
      .enum(["active", "scheduled", "expired", "all"])
      .optional()
      .describe("유효 기간 구분 필터 (기본 현재 유효 항목만)"),
    limit: z.number().int().min(1).max(50).default(20),
    project_context: projectContextArgSchema,
  },
  ontologyPinnedSummary: {
    as_of: z.string().trim().max(40).optional().describe("기준 시점(ISO 8601, 생략 시 현재)"),
    limit: z.number().int().min(1).max(20).default(20),
    project_context: projectContextArgSchema,
  },
  ontologySchema: {
    project_context: projectContextArgSchema,
  },
  ontologyCheck: {
    as_of: z.string().trim().max(40).optional().describe("기준 시점(ISO 8601, 생략 시 현재)"),
    expiring_within_days: z
      .number()
      .int()
      .min(1)
      .max(90)
      .optional()
      .describe("만료 임박 점검 기준 일수 (생략 시 TBox expiring_soon 규칙의 days 값 사용, 최대 90일)"),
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
    type: z.enum(["guide", "skill", "mcp", "bundle", "app"]).optional(),
    audience: z.enum(["dev", "ops", "docs", "all"]).optional(),
    tags: z.array(z.string()).optional(),
    limit: z.number().int().min(1).max(50).default(20),
    project_context: projectContextArgSchema,
  },
  catalogGetSkill: {
    slug: z.string().trim().min(2).max(64),
    plugin_slug: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .optional()
      .describe("패키지 플러그인 slug (멀티 스킬 패키지 내 스킬 조회 시)"),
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
  ontologyCreate: {
    entity_key: z
      .string()
      .trim()
      .min(3)
      .max(120)
      .describe("신규 레이어 1 식별자 (예: product.my-app, policy.korean-docs, infra.domain.example)"),
    domain_group: ontologyDomainGroupSchema.describe("도메인 그룹"),
    attributes: z
      .record(z.string(), z.unknown())
      .describe("도메인 스키마 속성 (시크릿 항목은 env·stored_in 이름표만 허용, 실물 값 금지)"),
    title: z.string().trim().max(200).optional().describe("표시 제목 (생략 시 속성에서 자동 추출)"),
    summary: z.string().trim().max(500).optional().describe("한 줄 요약 (생략 시 속성에서 자동 추출)"),
    pinned: z.boolean().optional().describe("핵심 요약 목차(pinned) 고정 여부"),
    valid_from: z.string().trim().max(40).nullable().optional().describe("적용 시작일 ISO 8601 (선택)"),
    valid_to: z.string().trim().max(40).nullable().optional().describe("만료일 ISO 8601 (선택)"),
    status: z
      .enum(["verified", "inferred", "needs-review"])
      .optional()
      .describe("즉시 반영 시 지정할 상태 (기본 verified, 권한 없을 시 needs-review만 허용)"),
    direct_apply: z
      .boolean()
      .optional()
      .describe(
        "기본 false(검토 대기 needs-review 초안으로 등록). ontology:write 스코프와 knowledge.write 권한 동시 보유 시에만 true로 즉시 반영",
      ),
    reason: z.string().trim().min(2).max(500).describe("신규 등록 사유"),
    project_context: projectContextArgSchema,
  },
  ontologyProposeChange: {
    entity_key: z.string().trim().min(3).max(120),
    attributes_patch: z.record(z.string(), z.unknown()),
    reason: z.string().trim().min(3).max(500),
    title: z.string().trim().max(200).optional().describe("표시 제목 수정 (선택)"),
    summary: z.string().trim().max(500).optional().describe("한 줄 요약 수정 (선택)"),
    pinned: z.boolean().optional().describe("핵심 요약 목차(pinned) 고정 여부 (선택)"),
    valid_from: z.string().trim().max(40).nullable().optional().describe("적용 시작일 ISO 8601 (선택)"),
    valid_to: z.string().trim().max(40).nullable().optional().describe("만료일 ISO 8601 (선택)"),
    direct_apply: z
      .boolean()
      .optional()
      .describe(
        "기본 false(원본 비파괴 kb_proposals 대기 큐 저장, 원본 verified 유지 및 proposalId 반환). ontology:write 스코프와 knowledge.write 권한 동시 보유 시에만 true로 즉시 반영",
      ),
    project_context: projectContextArgSchema,
  },
  ontologySupersede: {
    old_entity_key: z.string().trim().min(3).max(120).describe("만료 마감할 기존 항목 식별자"),
    new_entity_key: z.string().trim().min(3).max(120).describe("새로 연결할 항목 식별자"),
    domain_group: ontologyDomainGroupSchema.optional().describe("생략 시 기존 항목 도메인 그룹 상속"),
    title: z.string().trim().max(200).optional(),
    summary: z.string().trim().max(500).optional(),
    attributes: z.record(z.string(), z.unknown()).describe("신규 항목 속성"),
    effective_from: z.string().trim().max(40).optional().describe("교체 적용일 ISO 8601 (생략 시 현재)"),
    valid_to: z.string().trim().max(40).nullable().optional().describe("신규 항목 만료일 ISO 8601 (선택)"),
    pinned: z.boolean().optional().describe("신규 항목 핵심 고정 여부 (생략 시 기존 값 상속)"),
    direct_apply: z.boolean().optional().describe("기본 true (즉시 교체 반영)"),
    reason: z.string().trim().min(2).max(500).describe("교체 사유"),
    project_context: projectContextArgSchema,
  },
  fellowRecommendContext: {
    stacks: z.array(z.string().trim().min(1)).max(30).optional().describe("감지된 프레임워크/언어 목록 (예: nestjs, react, typescript)"),
    files: z.array(z.string().trim().min(1)).max(50).optional().describe("주요 파일/폴더 경로 신호 (예: server/package.json, web/vite.config.ts)"),
    keywords: z.array(z.string().trim().min(1)).max(30).optional().describe("추가 작업 키워드"),
    existing_keys: z.array(z.string().trim().min(1)).max(100).optional().describe(".agents/context.lock.json에 이미 채택된 canonicalKey 목록"),
    project_context: projectContextArgSchema,
  },
  fellowPullContext: {
    canonical_keys: z
      .array(z.string().trim().min(3))
      .min(1)
      .max(30)
      .describe("채택·업데이트할 플러그인/스킬/가이드 키 (예: bundle.fullstack, app.ui-kit, skill.code-review, guide.server-nestjs)"),
    project_context: projectContextArgSchema,
  },
  fellowCheckDrift: {
    items: z
      .array(
        z.object({
          canonicalKey: z.string().trim().min(3),
          version: z.string().trim().min(1),
          baseHash: z.string().trim().min(8),
          observedHash: z.string().trim().nullable().optional(),
          mode: z.enum(["tracked", "frozen"]).optional(),
          targetPath: z.string().trim().optional(),
        }),
      )
      .max(100)
      .describe(".agents/context.lock.json의 채택 항목과 현재 파일 해시 목록"),
    project_context: projectContextArgSchema,
  },
  fellowFreezeContext: {
    canonical_key: z.string().trim().min(3).describe("프리징 또는 해제할 항목 키"),
    reason: z.string().trim().max(300).optional().describe("이 프로젝트에서 독자 유지(프리징)하는 사유"),
    unfreeze: z.boolean().optional().describe("true이면 프리징을 해제하고 추적(tracked)으로 복귀"),
    project_context: projectContextArgSchema,
  },
  fellowProposeUpstream: {
    canonical_key: z.string().trim().min(3).describe("개선안을 역기여할 원본 카탈로그 항목 키"),
    base_version: z.string().trim().min(1).describe(".agents/context.lock.json 기준 버전"),
    content_body: z.string().nullable().optional().describe("개선된 마크다운 본문(guide 본문 또는 SKILL.md)"),
    files: z
      .array(
        z.object({
          relPath: z.string().trim().min(1).max(240),
          content: z.string().optional(),
          contentBase64: z.string().optional(),
          mimeType: z.string().trim().max(120).optional(),
          isBinary: z.boolean().optional(),
          executable: z.boolean().optional(),
        }),
      )
      .max(200)
      .optional()
      .describe("스킬 하위 첨부 파일 변경분 (텍스트 content 또는 바이너리 contentBase64)"),
    summary: z.string().trim().min(3).max(500).describe("무엇을 왜 개선했는지 1~2문장 요약"),
    project_context: projectContextArgSchema,
  },
};
