import { Inject, Injectable } from "@nestjs/common";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CATALOG_FACADE_TOKEN, type CatalogFacade } from "../../catalog";
import {
  IDENTITY_FACADE_TOKEN,
  type AuthPrincipal,
  type IdentityFacade,
  type ProjectAccessContext,
} from "../../identity";
import { ONTOLOGY_FACADE_TOKEN, type OntologyFacade } from "../../ontology";
import { McpGuardService, type McpRequestContext } from "./mcp-guard.service";
import { mcpToolSchemas } from "./mcp.requests";

@Injectable()
export class McpServerFactory {
  constructor(
    @Inject(McpGuardService) private readonly guardService: McpGuardService,
    @Inject(IDENTITY_FACADE_TOKEN) private readonly identity: IdentityFacade,
    @Inject(ONTOLOGY_FACADE_TOKEN) private readonly ontology: OntologyFacade,
    @Inject(CATALOG_FACADE_TOKEN) private readonly catalog: CatalogFacade,
  ) {}

  async createServerForRequest(ctx: McpRequestContext): Promise<McpServer> {
    const instructions = await this.buildInstructions(ctx);
    const server = new McpServer(
      {
        name: "cowork",
        version: "0.3.3",
      },
      {
        instructions,
      },
    );

    this.registerTools(server, ctx);
    this.registerResources(server, ctx);
    this.registerPrompts(server);
    return server;
  }

  private async buildInstructions(ctx: McpRequestContext): Promise<string> {
    const pinnedSummary = await this.ontology.getPinnedSummary({ limit: 20 });
    const pinnedBlock = pinnedSummary.markdown ? `\n\n${pinnedSummary.markdown}` : "";

    if (!ctx.boundProject) {
      return [
        "Cowork Remote MCP 서버에 전역 모드로 연결되었습니다.",
        "1. 회사 공통 지식베이스·플러그인 조회 및 제안·생성(`ontology_search`, `ontology_pinned_summary`, `ontology_get`, `ontology_impact`, `ontology_schema`, `ontology_check`, `ontology_create`, `ontology_propose_change`, `ontology_supersede`, `catalog_search`, `catalog_get_skill`, `catalog_get_mcp_spec`)은 OAuth 2.1 브라우저 로그인 또는 PAT 토큰으로 즉시 호출할 수 있습니다.",
        "2. 프로젝트 파일 동기화(`cowork_project_context`, `cowork_recommend_context`, `cowork_pull_context`, `cowork_check_drift`, `cowork_freeze_context`, `cowork_propose_upstream`)는 저장소 루트의 `.agents/context.lock.json` 또는 `.cowork-project.json`의 `project_context: { project }`가 필요합니다.",
        "3. 사용자가 명시적으로 'Cowork로 온보딩해 줘'라고 요청한 경우 현재 저장소를 파악한 뒤 `cowork_init_project`를 호출하세요.",
      ].join("\n") + pinnedBlock;
    }

    const project = ctx.boundProject.project;
    const bundle = await this.ontology.getProjectContext(project.ontologyProductKey);
    const policyLines = bundle.policies
      .slice(0, 10)
      .map((p) => `- ${p.entityKey}: ${p.title}`)
      .join("\n");

    return [
      `Cowork Remote MCP에 프로젝트 '${project.slug}'(${project.name}) 문맥으로 연결되었습니다.`,
      project.ontologyProductKey ? `연결 제품 지식베이스: ${project.ontologyProductKey}` : "",
      policyLines ? `적용 정책 요약:\n${policyLines}` : "",
      pinnedSummary.markdown || "",
      "규칙: `.agents/context.lock.json` 기준으로 모든 스킬·규칙의 단일 Git 원본을 `.agents/skills/<skill-slug>/`에 배치합니다. `agents_routed` 필수 규칙만 루트 `AGENTS.md` 라우팅 표에 기록하고, `.claude/skills/`, `.cursor/skills/`, `.codex/skills/`, `.grok/skills/` 등 참여 에이전트별 경로는 로컬 심링크(Windows 정션)로 연결한 뒤 `.gitignore`로 제외하세요. 온보딩·검진·업데이트·프리징·역기여가 필요하면 `cowork_*_context` / `cowork_propose_upstream` 도구를 호출하세요.",
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  private async runOrgTool<T>(
    ctx: McpRequestContext,
    toolName: string,
    projectContextArg: { project: string; markerToken?: string } | undefined,
    handler: () => Promise<T>,
  ) {
    const started = Date.now();
    let projectSlug: string | null = ctx.boundProject?.project.slug ?? null;
    let guardMode: "project_query" | "marker_verified" | "pat_org_open" = "pat_org_open";
    try {
      if (ctx.boundProject || projectContextArg?.project) {
        const access = await this.guardService.enforceProjectGuard(ctx, projectContextArg);
        projectSlug = access.project.slug;
        guardMode = access.guardMode;
      }
      const data = await handler();
      await this.guardService.safeAudit({
        userId: ctx.principal.userId,
        patId: ctx.principal.patId ?? null,
        projectSlug,
        guardMode,
        method: "tools/call",
        targetName: toolName,
        status: "ok",
        latencyMs: Date.now() - started,
      });
      return McpServerFactory.toTextToolResult(data);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.guardService.safeAudit({
        userId: ctx.principal.userId,
        patId: ctx.principal.patId ?? null,
        projectSlug: projectContextArg?.project ?? projectSlug,
        guardMode: message.includes("COWORK_PROJECT_GUARD_REQUIRED") ? "rejected" : guardMode,
        method: "tools/call",
        targetName: toolName,
        status: "denied",
        latencyMs: Date.now() - started,
      });
      return McpServerFactory.toErrorToolResult(message);
    }
  }

  private async runGuardedTool<T>(
    ctx: McpRequestContext,
    toolName: string,
    projectContextArg: { project: string; markerToken?: string } | undefined,
    handler: (access: ProjectAccessContext) => Promise<T>,
  ) {
    const started = Date.now();
    try {
      const access = await this.guardService.enforceProjectGuard(ctx, projectContextArg);
      const data = await handler(access);
      await this.guardService.safeAudit({
        userId: ctx.principal.userId,
        patId: ctx.principal.patId ?? null,
        projectSlug: access.project.slug,
        guardMode: access.guardMode,
        method: "tools/call",
        targetName: toolName,
        status: "ok",
        latencyMs: Date.now() - started,
      });
      return McpServerFactory.toTextToolResult(data);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.guardService.safeAudit({
        userId: ctx.principal.userId,
        patId: ctx.principal.patId ?? null,
        projectSlug: projectContextArg?.project ?? ctx.boundProject?.project.slug ?? null,
        guardMode: message.includes("COWORK_PROJECT_GUARD_REQUIRED") ? "rejected" : "project_query",
        method: "tools/call",
        targetName: toolName,
        status: "denied",
        latencyMs: Date.now() - started,
      });
      return McpServerFactory.toErrorToolResult(message);
    }
  }

  private registerTools(server: McpServer, ctx: McpRequestContext): void {
    server.registerTool(
      "cowork_init_project",
      {
        title: "새·기존 저장소를 Cowork에 원클릭 온보딩 (자동 등록 + 추천)",
        description:
          "사용자가 명시적으로 현재 저장소를 Cowork 조직에 온보딩/등록해 달라고 요청했을 때만 호출합니다. 개인·외부 프로젝트에서는 절대 자동 호출하지 마세요. 프로젝트를 자동 등록(또는 기존 조회)하고 .mcp.json 스니펫, 비비밀 폴더 표식 project_context(project), 스택 맞춤 가이드·스킬·번들 추천 목록을 한 번에 반환합니다.",
        inputSchema: mcpToolSchemas.coworkInitProject,
      },
      async ({ slug, name, repo_slug, visibility, stacks, files, keywords }) => {
        const started = Date.now();
        try {
          const onboarded = await this.identity.ensureProjectForOnboarding({
            principal: ctx.principal,
            slug,
            name,
            repoSlug: repo_slug ?? null,
            visibility,
          });
          const recommended = await this.catalog.recommendContext(
            { stacks, files, keywords },
            ctx.principal,
          );
          await this.guardService.safeAudit({
            userId: ctx.principal.userId,
            patId: ctx.principal.patId ?? null,
            projectSlug: onboarded.project.slug,
            guardMode: ctx.boundProject ? ctx.boundProject.guardMode : "initialize_open",
            method: "tools/call",
            targetName: "cowork_init_project",
            status: "ok",
            latencyMs: Date.now() - started,
          });
          return McpServerFactory.toTextToolResult({
            created: onboarded.created,
            project: onboarded.project,
            projectContext: {
              project: onboarded.project.slug,
            },
            markerJson: onboarded.markerJson,
            mcpJson: onboarded.mcpJson,
            recommendations: recommended.recommendations,
            symlinkGuide: {
              canonicalSourceDir: ".agents/skills",
              agentSkillDirs: [".claude/skills", ".cursor/skills", ".codex/skills", ".grok/skills"],
              gitignoreEntries: [
                ".mcp.json",
                ".claude/skills/",
                ".cursor/skills/",
                ".codex/skills/",
                ".grok/skills/",
              ],
            },
            nextSteps: [
              "1. 위 recommendations 목록을 사용자에게 보여주고 채택할 플러그인·스킬·가이드를 확인받으세요.",
              "2. 저장소 루트에 mcpJson 내용(토큰 없는 OAuth 2.1 URL)으로 .mcp.json을 생성하고 .gitignore에 .mcp.json 및 도구별 스킬 링크 경로(.claude/skills/, .cursor/skills/, .codex/skills/, .grok/skills/)를 추가하세요.",
              "3. 사용자가 선택한 canonicalKey로 cowork_pull_context를 호출하세요(전역 연결이면 위 projectContext를 project_context 인자로 함께 전달).",
              "4. 반환된 모든 스킬·규칙을 단일 Git 원본 경로(`.agents/skills/<slug>/`)와 `.agents/context.lock.json`에 기록하고, 루트 `AGENTS.md` 관리 블록에는 `agents_routed` 필수 규칙 라우팅 표만 반영하세요(일반 스킬 목록은 온디맨드 자동 탐색 유지를 위해 중복 기재하지 않습니다).",
              "5. `.agents/skills/`를 직접 읽지 않는 로컬 도구를 위해 `.claude/skills/<slug>`, `.cursor/skills/<slug>`, `.codex/skills/<slug>`, `.grok/skills/<slug>` → `.agents/skills/<slug>` 심링크/정션을 연결(Git 제외)한 뒤 cowork_check_drift로 동기화 상태를 검증하세요.",
            ],
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          await this.guardService.safeAudit({
            userId: ctx.principal.userId,
            patId: ctx.principal.patId ?? null,
            projectSlug: slug,
            guardMode: "rejected",
            method: "tools/call",
            targetName: "cowork_init_project",
            status: "denied",
            latencyMs: Date.now() - started,
          });
          return McpServerFactory.toErrorToolResult(message);
        }
      },
    );

    server.registerTool(
      "cowork_project_context",
      {
        title: "현재 프로젝트 온톨로지 및 번들 문맥 조회",
        description:
          "연결된 프로젝트의 제품 온톨로지, 적용 정책, 관련 도메인, 시크릿 위치표 및 추천 번들을 반환합니다.",
        inputSchema: mcpToolSchemas.coworkProjectContext,
      },
      async ({ project_context }) =>
        this.runGuardedTool(ctx, "cowork_project_context", project_context, async (access) => {
          const [ontologyBundle, bundles] = await Promise.all([
            this.ontology.getProjectContext(access.project.ontologyProductKey),
            this.catalog.listBundles(ctx.principal),
          ]);
          return {
            project: access.project,
            guardMode: access.guardMode,
            ontology: ontologyBundle,
            bundles,
          };
        }),
    );

    server.registerTool(
      "ontology_search",
      {
        title: "지식베이스 검색 (기본 현재 유효 항목만)",
        description:
          "회사 인프라, 시크릿 위치표, 제품, 정책, 역할, 용어집 항목을 검색합니다. 기본값은 현재 유효한 항목만 반환하며 as_of/include_expired/include_scheduled/validity로 시간축 필터가 가능합니다.",
        inputSchema: mcpToolSchemas.ontologySearch,
      },
      async ({
        q,
        namespace,
        domain_group,
        status,
        pinned,
        as_of,
        include_expired,
        include_scheduled,
        validity,
        limit,
        project_context,
      }) =>
        this.runOrgTool(ctx, "ontology_search", project_context, () =>
          this.ontology.searchEntities({
            q,
            namespace,
            domainGroup: domain_group,
            status,
            pinned,
            asOf: as_of,
            includeExpired: include_expired,
            includeScheduled: include_scheduled,
            validity,
            size: limit,
          }),
        ),
    );

    server.registerTool(
      "ontology_pinned_summary",
      {
        title: "핵심(pinned) 지식베이스 요약 지도 조회",
        description:
          "TBox 헤더와 유효한 핵심(pinned=true) 항목 10~20줄 목차(키·이름·유형·핵심 관계)를 반환합니다.",
        inputSchema: mcpToolSchemas.ontologyPinnedSummary,
      },
      async ({ as_of, limit, project_context }) =>
        this.runOrgTool(ctx, "ontology_pinned_summary", project_context, () =>
          this.ontology.getPinnedSummary({ asOf: as_of, limit }),
        ),
    );

    server.registerTool(
      "ontology_schema",
      {
        title: "지식베이스 TBox 스키마(유형·관계·규칙) 조회",
        description:
          "등록된 지식베이스 유형 사전(entityTypes), 의미 관계 사전(relationTypes), 점검 규칙(constraints)을 조회합니다.",
        inputSchema: mcpToolSchemas.ontologySchema,
      },
      async ({ project_context }) =>
        this.runOrgTool(ctx, "ontology_schema", project_context, () =>
          this.ontology.getSchema(),
        ),
    );

    server.registerTool(
      "ontology_check",
      {
        title: "지식베이스 점검 위반·후보 조회",
        description:
          "필수 관계·필드 누락 및 고아 시크릿 위반(constraintViolations)과 중복·상충·만료 임박 후보를 조회합니다(자동 삭제 없음).",
        inputSchema: mcpToolSchemas.ontologyCheck,
      },
      async ({ as_of, expiring_within_days, project_context }) =>
        this.runOrgTool(ctx, "ontology_check", project_context, () =>
          this.ontology.getReviewCandidates({
            asOf: as_of,
            expiringWithinDays: expiring_within_days,
          }),
        ),
    );

    server.registerTool(
      "ontology_get",
      {
        title: "레이어 1 엔티티 단건 상세 조회",
        description: "entity_key(예: product.cowork, policy.no-secrets)의 속성과 연결 관계를 조회합니다.",
        inputSchema: mcpToolSchemas.ontologyGet,
      },
      async ({ entity_key, project_context }) =>
        this.runOrgTool(ctx, "ontology_get", project_context, async () => {
          const entity = await this.ontology.getEntityByKey(entity_key);
          if (!entity) {
            throw new Error(`레이어 1 엔티티 '${entity_key}'를 찾을 수 없습니다.`);
          }
          return entity;
        }),
    );

    server.registerTool(
      "ontology_impact",
      {
        title: "레이어 1·2 변경 영향도 분석",
        description:
          "PostgreSQL WITH RECURSIVE를 사용해 특정 레이어 1 엔티티 변경 시 영향받는 엔티티와 스킬·MCP·번들을 분석합니다.",
        inputSchema: mcpToolSchemas.ontologyImpact,
      },
      async ({ entity_key, max_depth, project_context }) =>
        this.runOrgTool(ctx, "ontology_impact", project_context, () =>
          this.ontology.analyzeImpact(entity_key, max_depth),
        ),
    );

    server.registerTool(
      "catalog_search",
      {
        title: "레이어 2 마켓스토어 카탈로그 검색",
        description: "권한 범위 내 공개 및 사내 스킬, 승인 MCP, 번들 목록을 탐색합니다.",
        inputSchema: mcpToolSchemas.catalogSearch,
      },
      async ({ q, type, audience, tags, limit, project_context }) =>
        this.runOrgTool(ctx, "catalog_search", project_context, () =>
          this.catalog.searchCatalog(
            { q, itemType: type, audience, tags, size: limit },
            ctx.principal,
          ),
        ),
    );

    server.registerTool(
      "catalog_get_skill",
      {
        title: "스킬·통합 플러그인 SKILL.md 또는 참조 문서 로드",
        description:
          "점진적 공개 원칙에 따라 지정한 스킬(또는 스킬 역량을 가진 통합 앱 플러그인)의 SKILL.md 본문 또는 하위 references/* 파일 1건을 불러옵니다.",
        inputSchema: mcpToolSchemas.catalogGetSkill,
      },
      async ({ slug, plugin_slug, file_path, project_context }) =>
        this.runOrgTool(ctx, "catalog_get_skill", project_context, async () => {
          if (plugin_slug) {
            if (file_path) {
              const file = await this.catalog.getPluginSkillFile(
                plugin_slug,
                slug,
                file_path,
                ctx.principal,
              );
              if (!file) {
                throw new Error(
                  `플러그인 '${plugin_slug}' 스킬 '${slug}'의 첨부 파일 '${file_path}'를 찾을 수 없습니다.`,
                );
              }
              return file;
            }
            const skill = await this.catalog.getPluginSkillDetail(
              plugin_slug,
              slug,
              ctx.principal,
            );
            if (!skill) {
              throw new Error(`플러그인 '${plugin_slug}'의 스킬 '${slug}'를 찾을 수 없습니다.`);
            }
            return skill;
          }
          if (file_path) {
            const file = await this.catalog.getSkillFile(slug, file_path, ctx.principal);
            if (!file) {
              throw new Error(`스킬 '${slug}'의 첨부 파일 '${file_path}'를 찾을 수 없습니다.`);
            }
            return file;
          }
          const skill = await this.catalog.getSkillDetail(slug, ctx.principal);
          if (!skill) {
            throw new Error(`스킬 '${slug}'를 찾을 수 없습니다.`);
          }
          return skill;
        }),
    );

    server.registerTool(
      "catalog_get_mcp_spec",
      {
        title: "승인 MCP 명세 및 시크릿 이름표 조회",
        description:
          "승인된 MCP 서버 연결 명세와 필요한 환경변수 이름표(실물 제외)를 반환합니다.",
        inputSchema: mcpToolSchemas.catalogGetMcpSpec,
      },
      async ({ canonical_key, project_context }) =>
        this.runOrgTool(ctx, "catalog_get_mcp_spec", project_context, async () => {
          const mcp = await this.catalog.getMcpByKey(canonical_key, ctx.principal);
          if (!mcp) {
            throw new Error(`승인 MCP '${canonical_key}'를 찾을 수 없습니다.`);
          }
          return mcp;
        }),
    );

    server.registerTool(
      "ontology_create",
      {
        title: "레이어 1 지식베이스 신규 항목 생성·제안",
        description:
          "새 제품·도메인·계정·보안 키 이름표·정책·역할·용어 항목을 등록합니다. 기본값은 검토 대기(needs-review) 초안으로 저장되며, ontology:write 스코프와 knowledge.write 권한을 모두 가진 경우에만 direct_apply=true로 즉시 반영(verified/inferred)할 수 있습니다.",
        inputSchema: mcpToolSchemas.ontologyCreate,
      },
      async ({
        entity_key,
        domain_group,
        attributes,
        title,
        summary,
        pinned,
        valid_from,
        valid_to,
        status,
        direct_apply,
        reason,
        project_context,
      }) =>
        this.runOrgTool(ctx, "ontology_create", project_context, async () => {
          if (!McpServerFactory.hasOntologyProposeScope(ctx.principal)) {
            throw new Error("'ontology:propose' 또는 'ontology:write' 스코프가 필요합니다.");
          }
          const wantsDirect =
            direct_apply === true || status === "verified" || status === "inferred";
          if (wantsDirect && !McpServerFactory.canDirectOntologyWrite(ctx.principal)) {
            throw new Error(
              "지식베이스 즉시 반영(direct_apply/verified/inferred)에는 'ontology:write' 스코프와 'knowledge.write' 권한이 필요합니다. direct_apply 없이 검토 대기(needs-review) 초안으로 제안하세요.",
            );
          }
          return this.ontology.createEntity({
            entityKey: entity_key,
            domainGroup: domain_group,
            title,
            summary,
            attributes,
            pinned,
            validFrom: valid_from,
            validTo: valid_to,
            reason,
            actorId: ctx.principal.userId,
            directApply: Boolean(direct_apply),
            status,
            sourceChannel: "mcp",
          });
        }),
    );

    server.registerTool(
      "ontology_propose_change",
      {
        title: "레이어 1 지식베이스 변경 제안 · 수정",
        description:
          "기존 지식베이스 항목의 속성·제목·요약·핵심 고정(pinned)·유효 기간 변경을 제안합니다. 기본값(direct_apply=false)은 원본 verified 항목을 덮어쓰거나 강등하지 않고 kb_proposals 대기 큐에 저장해 proposalId를 반환하며, ontology:write 스코프와 knowledge.write 권한을 모두 가진 경우에만 direct_apply=true로 즉시 반영할 수 있습니다.",
        inputSchema: mcpToolSchemas.ontologyProposeChange,
      },
      async ({
        entity_key,
        attributes_patch,
        reason,
        title,
        summary,
        pinned,
        valid_from,
        valid_to,
        direct_apply,
        project_context,
      }) =>
        this.runOrgTool(ctx, "ontology_propose_change", project_context, async () => {
          if (!McpServerFactory.hasOntologyProposeScope(ctx.principal)) {
            throw new Error("'ontology:propose' 또는 'ontology:write' 스코프가 필요합니다.");
          }
          if (direct_apply === true && !McpServerFactory.canDirectOntologyWrite(ctx.principal)) {
            throw new Error(
              "지식베이스 즉시 반영(direct_apply)에는 'ontology:write' 스코프와 'knowledge.write' 권한이 필요합니다. direct_apply 없이 원본을 유지한 변경 제안(kb_proposals)으로 제안하세요.",
            );
          }
          return this.ontology.proposeChange({
            entityKey: entity_key,
            attributesPatch: attributes_patch,
            reason,
            actorId: ctx.principal.userId,
            directApply: Boolean(direct_apply),
            title,
            summary,
            pinned,
            validFrom: valid_from,
            validTo: valid_to,
            sourceChannel: "mcp",
          });
        }),
    );

    server.registerTool(
      "ontology_supersede",
      {
        title: "레이어 1 지식베이스 항목 교체 (기존 기간 마감 + 신규 연결)",
        description:
          "기존 항목을 덮어쓰지 않고 만료일(valid_to)로 마감한 뒤 신규 항목(valid_from)을 연결 생성합니다. ontology:write 스코프와 knowledge.write 권한이 모두 필요합니다.",
        inputSchema: mcpToolSchemas.ontologySupersede,
      },
      async ({
        old_entity_key,
        new_entity_key,
        domain_group,
        title,
        summary,
        attributes,
        effective_from,
        valid_to,
        pinned,
        direct_apply,
        reason,
        project_context,
      }) =>
        this.runOrgTool(ctx, "ontology_supersede", project_context, async () => {
          if (!McpServerFactory.canDirectOntologyWrite(ctx.principal)) {
            throw new Error(
              "지식베이스 교체(ontology_supersede)에는 'ontology:write' 스코프와 'knowledge.write' 권한이 필요합니다.",
            );
          }
          return this.ontology.supersedeEntity({
            oldEntityKey: old_entity_key,
            newEntityKey: new_entity_key,
            domainGroup: domain_group,
            title,
            summary,
            attributes,
            effectiveFrom: effective_from,
            validTo: valid_to,
            pinned,
            reason,
            actorId: ctx.principal.userId,
            directApply: direct_apply ?? true,
            sourceChannel: "mcp",
          });
        }),
    );

    server.registerTool(
      "cowork_recommend_context",
      {
        title: "프로젝트 온보딩용 플러그인·스킬·가이드 추천",
        description:
          "저장소의 스택·파일 신호를 기반으로 `.agents/skills/` 단일 원본 경로에 채택할 만한 스킬·규칙·플러그인을 추천합니다.",
        inputSchema: mcpToolSchemas.coworkRecommendContext,
      },
      async ({ stacks, files, keywords, existing_keys, project_context }) =>
        this.runGuardedTool(ctx, "cowork_recommend_context", project_context, () =>
          this.catalog.recommendContext(
            {
              stacks,
              files,
              keywords,
              existingKeys: existing_keys,
            },
            ctx.principal,
          ),
        ),
    );

    server.registerTool(
      "cowork_pull_context",
      {
        title: "선택한 플러그인·스킬·가이드를 `.agents/skills/` 단일 원본으로 가져오기",
        description:
          "선택한 플러그인·스킬·가이드의 전체 파일 본문, AGENTS.md `agents_routed` 라우팅 블록, `.agents/context.lock.json` 엔트리, 참여 에이전트 심링크 안내(`.claude/skills/`, `.cursor/skills/`, `.codex/skills/`, `.grok/skills/`)를 반환합니다.",
        inputSchema: mcpToolSchemas.coworkPullContext,
      },
      async ({ canonical_keys, project_context }) =>
        this.runGuardedTool(ctx, "cowork_pull_context", project_context, (access) =>
          this.catalog.pullContext(
            {
              projectId: access.project.id,
              projectSlug: access.project.slug,
              canonicalKeys: canonical_keys,
            },
            ctx.principal,
          ),
        ),
    );

    server.registerTool(
      "cowork_check_drift",
      {
        title: "프로젝트 규칙·스킬 버전 및 로컬 수정(Drift) 검진",
        description:
          ".agents/context.lock.json과 로컬 파일 해시를 서버 최신 버전과 대조해 up_to_date / outdated / drifted / frozen 상태와 권장 액션을 반환합니다.",
        inputSchema: mcpToolSchemas.coworkCheckDrift,
      },
      async ({ items, project_context }) =>
        this.runGuardedTool(ctx, "cowork_check_drift", project_context, (access) =>
          this.catalog.checkDrift(
            {
              projectId: access.project.id,
              items,
            },
            ctx.principal,
          ),
        ),
    );

    server.registerTool(
      "cowork_freeze_context",
      {
        title: "특정 규칙·스킬을 프로젝트 전용으로 프리징(또는 해제)",
        description:
          "이 프로젝트에서 독자 수정해 유지할 규칙·스킬을 frozen 상태로 고정하거나 tracked로 복귀시킵니다.",
        inputSchema: mcpToolSchemas.coworkFreezeContext,
      },
      async ({ canonical_key, reason, unfreeze, project_context }) =>
        this.runGuardedTool(ctx, "cowork_freeze_context", project_context, (access) =>
          this.catalog.freezeContext(
            {
              projectId: access.project.id,
              canonicalKey: canonical_key,
              reason,
              unfreeze,
            },
            ctx.principal,
          ),
        ),
    );

    server.registerTool(
      "cowork_propose_upstream",
      {
        title: "프로젝트 로컬 규칙·스킬 개선안을 조직 표준으로 역기여 제안",
        description:
          "프로젝트에서 검증된 가이드·스킬 수정본을 Cowork 운영자 검토 큐에 제안합니다. 승인 시 새 버전이 발행되어 다른 프로젝트에도 업데이트가 제안됩니다.",
        inputSchema: mcpToolSchemas.coworkProposeUpstream,
      },
      async ({ canonical_key, base_version, content_body, files, summary, project_context }) =>
        this.runGuardedTool(ctx, "cowork_propose_upstream", project_context, (access) =>
          this.catalog.proposeUpstream(
            {
              projectId: access.project.id,
              canonicalKey: canonical_key,
              baseVersion: base_version,
              contentBody: content_body,
              files,
              summary,
            },
            ctx.principal,
          ),
        ),
    );
  }

  private registerResources(server: McpServer, ctx: McpRequestContext): void {
    const ensureResourceGuard = async (uri: string, slugHint?: string) => {
      const access = await this.guardService.enforceProjectGuard(
        ctx,
        slugHint ? { project: slugHint } : undefined,
      );
      await this.guardService.safeAudit({
        userId: ctx.principal.userId,
        patId: ctx.principal.patId ?? null,
        projectSlug: access.project.slug,
        guardMode: access.guardMode,
        method: "resources/read",
        targetName: uri,
        status: "ok",
        latencyMs: 0,
      });
      return access;
    };

    server.registerResource(
      "project-overview",
      new ResourceTemplate("cowork://project/{slug}/overview", { list: undefined }),
      {
        title: "프로젝트 온톨로지 개요",
        description: "프로젝트 요약, 적용 정책, 관련 도메인 마크다운",
        mimeType: "text/markdown",
      },
      async (uri, variables) => {
        const slug = String(variables.slug ?? "");
        const access = await ensureResourceGuard(uri.href, slug);
        const bundle = await this.ontology.getProjectContext(access.project.ontologyProductKey);
        const md = [
          `# 프로젝트: ${access.project.name} (\`${access.project.slug}\`)`,
          access.project.repoSlug ? `- 저장소: \`${access.project.repoSlug}\`` : "",
          bundle.product ? `- 제품 온톨로지: \`${bundle.product.entityKey}\`` : "",
          "",
          "## 적용 정책",
          ...(bundle.policies.length > 0
            ? bundle.policies.map((p) => `- **${p.entityKey}** (${p.status}): ${p.title}`)
            : ["- 연결된 정책 없음"]),
        ]
          .filter(Boolean)
          .join("\n");

        return {
          contents: [{ uri: uri.href, mimeType: "text/markdown", text: md }],
        };
      },
    );

    const ensureOrgResourceAudit = async (uri: string) => {
      if (ctx.boundProject) {
        await this.guardService.safeAudit({
          userId: ctx.principal.userId,
          patId: ctx.principal.patId ?? null,
          projectSlug: ctx.boundProject.project.slug,
          guardMode: ctx.boundProject.guardMode,
          method: "resources/read",
          targetName: uri,
          status: "ok",
          latencyMs: 0,
        });
        return;
      }
      await this.guardService.safeAudit({
        userId: ctx.principal.userId,
        patId: ctx.principal.patId ?? null,
        projectSlug: null,
        guardMode: "pat_org_open",
        method: "resources/read",
        targetName: uri,
        status: "ok",
        latencyMs: 0,
      });
    };

    server.registerResource(
      "ontology-entity",
      new ResourceTemplate("cowork://ontology/{entity_key}", { list: undefined }),
      {
        title: "레이어 1 온톨로지 엔티티 스냅샷",
        mimeType: "application/json",
      },
      async (uri, variables) => {
        await ensureOrgResourceAudit(uri.href);
        const entityKey = String(variables.entity_key ?? "");
        const entity = await this.ontology.getEntityByKey(entityKey);
        if (!entity) {
          throw new Error(`엔티티 '${entityKey}'를 찾을 수 없습니다.`);
        }
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "application/json",
              text: JSON.stringify(entity, null, 2),
            },
          ],
        };
      },
    );

    server.registerResource(
      "skill-body",
      new ResourceTemplate("cowork://skills/{slug}/SKILL.md", { list: undefined }),
      {
        title: "스킬 본문 (SKILL.md)",
        mimeType: "text/markdown",
      },
      async (uri, variables) => {
        await ensureOrgResourceAudit(uri.href);
        const slug = String(variables.slug ?? "");
        const skill = await this.catalog.getSkillDetail(slug, ctx.principal);
        if (!skill) {
          throw new Error(`스킬 '${slug}'를 찾을 수 없습니다.`);
        }
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "text/markdown",
              text: skill.contentBody ?? "",
            },
          ],
        };
      },
    );

    server.registerResource(
      "skill-reference-file",
      new ResourceTemplate("cowork://skills/{slug}/{+rel_path}", { list: undefined }),
      {
        title: "스킬 하위 참조 파일",
        mimeType: "text/markdown",
      },
      async (uri, variables) => {
        await ensureOrgResourceAudit(uri.href);
        const slug = String(variables.slug ?? "");
        const relPath = String(variables.rel_path ?? "");
        const file = await this.catalog.getSkillFile(slug, relPath, ctx.principal);
        if (!file) {
          throw new Error(`스킬 '${slug}'의 파일 '${relPath}'를 찾을 수 없습니다.`);
        }
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: file.mimeType || "text/markdown",
              text: file.content ?? `[바이너리 파일: ${file.mimeType}, ${file.sizeBytes} bytes, downloadUrl=${file.downloadUrl}]`,
            },
          ],
        };
      },
    );

    server.registerResource(
      "approved-mcps",
      "cowork://mcps/approved",
      {
        title: "승인된 MCP 레지스트리 목록",
        mimeType: "application/json",
      },
      async (uri) => {
        await ensureOrgResourceAudit(uri.href);
        const mcps = await this.catalog.listApprovedMcps(ctx.principal);
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "application/json",
              text: JSON.stringify(mcps, null, 2),
            },
          ],
        };
      },
    );
  }

  private registerPrompts(server: McpServer): void {
    server.registerPrompt(
      "cowork_onboard",
      {
        title: "Cowork 프로젝트 원클릭 온보딩",
        description:
          "현재 저장소를 Cowork에 등록하고 스택에 맞는 조직 가이드·스킬을 추천·설치·검증합니다.",
      },
      () => ({
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                "현재 저장소를 Cowork 조직에 온보딩해 주세요.",
                "1. 현재 폴더명, git remote, package.json / 주요 설정 파일을 조사해 프로젝트 슬러그·이름·스택·파일 신호를 파악하세요.",
                "2. `cowork_init_project`를 호출해 프로젝트 등록 및 맞춤 추천 목록을 받아 사용자에게 보여주고 채택할 항목을 확인받으세요.",
                "3. 승인받으면 토큰 없는 OAuth 2.1 URL 기반 `.mcp.json` 생성(.gitignore에 `.mcp.json` 및 `.claude/skills/` · `.cursor/skills/` · `.codex/skills/` · `.grok/skills/` 포함) → `cowork_pull_context`로 모든 스킬·규칙을 단일 원본 `.agents/skills/<slug>/` 및 `.agents/context.lock.json`에 배치 → `AGENTS.md` 관리 블록에는 `agents_routed` 필수 규칙만 반영(일반 스킬 중복 기재 금지) → 참여 에이전트별 경로(`.claude/skills/<slug>`, `.cursor/skills/<slug>`, `.codex/skills/<slug>`, `.grok/skills/<slug>`) → `.agents/skills/<slug>` 로컬 심링크/정션 연결 → `cowork_check_drift`로 검증까지 완료해 주세요.",
              ].join("\n"),
            },
          },
        ],
      }),
    );

    server.registerPrompt(
      "cowork_doctor",
      {
        title: "Cowork 규칙·스킬 검진 및 업데이트",
        description:
          ".agents/context.lock.json과 로컬 파일 해시를 서버 최신판과 비교해 업데이트·프리징·역기여를 안내합니다.",
      },
      () => ({
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                "현재 저장소의 `.agents/context.lock.json`을 읽고 각 가이드·스킬 파일의 현재 SHA-256 해시를 계산한 뒤 `cowork_check_drift`를 호출해 주세요.",
                "- `outdated` 항목은 변경 요약을 보여주고 `cowork_pull_context` 업데이트 여부를 물어보세요.",
                "- `drifted` 항목은 프로젝트 전용 프리징(`cowork_freeze_context`) 또는 조직 표준 역기여(`cowork_propose_upstream`) 중 선택지를 안내하세요.",
              ].join("\n"),
            },
          },
        ],
      }),
    );
  }

  // OAuth 토큰 스코프와 사용자 RBAC 권한을 동시에 확인해 과도한 위임 쓰기를 차단합니다.
  private static hasOntologyProposeScope(principal: AuthPrincipal): boolean {
    return (
      principal.scopes.includes("ontology:propose") ||
      principal.scopes.includes("ontology:write")
    );
  }

  private static canDirectOntologyWrite(principal: AuthPrincipal): boolean {
    return (
      principal.scopes.includes("ontology:write") &&
      (principal.role === "owner" || Boolean(principal.permissions?.includes("knowledge.write")))
    );
  }

  private static toTextToolResult(data: unknown) {
    return {
      content: [
        {
          type: "text" as const,
          text: typeof data === "string" ? data : JSON.stringify(data, null, 2),
        },
      ],
    };
  }

  private static toErrorToolResult(message: string) {
    return {
      isError: true,
      content: [{ type: "text" as const, text: message }],
    };
  }
}
