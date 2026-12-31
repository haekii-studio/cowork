import crypto from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { BRANDING_FACADE_TOKEN, type BrandingFacade } from "../../../branding";
import { CATALOG_FACADE_TOKEN, type CatalogFacade } from "../../../catalog";
import { FEED_FACADE_TOKEN, type FeedFacade } from "../../../feed";
import {
  IDENTITY_FACADE_TOKEN,
  type AuthPrincipal,
  type IdentityFacade,
} from "../../../identity";
import { ONTOLOGY_FACADE_TOKEN, type OntologyFacade } from "../../../ontology";
import type { AssistantMemoryCategory } from "../../assistant.facade";
import type { AgentRuntimeTool } from "../../domain/agent-runtime.port";
import { ASSISTANT_REPOSITORY, type AssistantRepository } from "../../domain/assistant.repository";
import { AssistantMemory } from "../../domain/memory/assistant-memory";
import {
  LLM_PROVIDER_REPOSITORY,
  type LlmProviderRepository,
} from "../../domain/provider/llm-provider.repository";
import { AssistantApproval } from "../../domain/thread/assistant-approval";

/**
 * 워크스페이스 에이전트가 사용하는 내부 코어 도구(*Facade 직접 호출)와 2단계 승인 쓰기 도구를 조립합니다.
 */
@Injectable()
export class AssistantToolBuilder {
  constructor(
    @Inject(ONTOLOGY_FACADE_TOKEN) private readonly ontology: OntologyFacade,
    @Inject(CATALOG_FACADE_TOKEN) private readonly catalog: CatalogFacade,
    @Inject(FEED_FACADE_TOKEN) private readonly feed: FeedFacade,
    @Inject(ASSISTANT_REPOSITORY) private readonly repo: AssistantRepository,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Optional() @Inject(BRANDING_FACADE_TOKEN) private readonly branding?: BrandingFacade,
    @Optional() @Inject(IDENTITY_FACADE_TOKEN) private readonly identity?: IdentityFacade,
    @Optional() @Inject(LLM_PROVIDER_REPOSITORY) private readonly providerRepo?: LlmProviderRepository,
  ) {}

  buildCoreTools(params: CoreToolBuildParams): AgentRuntimeTool[] {
    const {
      principal,
      threadId,
      onApprovalCreated,
      createExternalApproval,
      includeWriteApprovalTools = true,
      profileId,
      profileScope,
      includeLegacyUnscoped,
      roomMemoryRoomId,
    } = params;

    const readTools: AgentRuntimeTool[] = [
      {
        name: "workspace_overview",
        description:
          "현재 Cowork 워크스페이스의 브랜딩(이름·소개·버전), 등록된 조직 에이전트, 활성 AI 프로바이더(키 제외), 활성 멤버 수를 조회합니다.",
        source: "core",
        inputJsonSchema: { type: "object", properties: {} },
        execute: async () => {
          const [brandingInfo, users, profiles, providers] = await Promise.all([
            this.branding ? this.branding.getPublicBranding() : Promise.resolve(null),
            this.identity ? this.identity.listActiveUsers() : Promise.resolve([]),
            this.tx.inReadTx(() => this.repo.listAccessibleProfiles(principal.userId)),
            this.providerRepo ? this.tx.inReadTx(() => this.providerRepo!.listActive()) : Promise.resolve([]),
          ]);
          const orgAgents = profiles.filter((p) => p.scope !== "personal");
          return {
            branding: brandingInfo
              ? {
                  name: brandingInfo.name,
                  tagline: brandingInfo.tagline,
                  serverVersion: brandingInfo.serverVersion,
                }
              : null,
            activeMemberCount: users.length,
            agents: orgAgents.map((a) => ({
              id: a.id,
              name: a.name,
              handle: a.handle,
              engine: a.engine,
              preferredModel: a.preferredModel,
              description: a.description,
            })),
            llmProviders: providers
              .filter((p) => p.enabled)
              .map((p) => ({
                id: p.id,
                name: p.name,
                providerType: p.providerType,
                defaultModel: p.defaultModel,
                isDefault: p.isDefault,
              })),
          };
        },
      },
      {
        name: "workspace_list_members",
        description: "현재 워크스페이스의 활성 멤버 목록(이름·이메일·역할·직함)을 조회합니다.",
        source: "core",
        inputJsonSchema: { type: "object", properties: {} },
        execute: async () => {
          if (!this.identity) return [];
          const users = await this.identity.listActiveUsers();
          return users.map((u) => ({
            id: u.id,
            displayName: u.displayName,
            email: u.email,
            role: u.role,
            title: u.title ?? "",
          }));
        },
      },
      {
        name: "ontology_search",
        description:
          "회사 지식베이스(제품·서버·서비스·인프라·정책·역할·용어·시크릿 위치표 등)를 검색합니다. 기본값은 현재 유효한 항목만 반환하며 asOf/includeExpired/includeScheduled/validity로 시간축 필터가 가능합니다.",
        source: "core",
        inputJsonSchema: {
          type: "object",
          properties: {
            q: { type: "string", description: "검색 키워드" },
            namespace: {
              type: "string",
              description: "네임스페이스 필터 (예: infra, service, secret, product, policy, role, glossary, hr, vendor 등)",
            },
            domainGroup: {
              type: "string",
              description: "TBox 도메인 그룹 슬러그 필터 (예: hosts, services, domains, products, policies 등)",
            },
            status: {
              type: "string",
              enum: ["verified", "inferred", "needs-review"],
              description: "검증 상태 필터",
            },
            pinned: { type: "boolean", description: "핵심(pinned) 항목만 필터링" },
            asOf: { type: "string", description: "기준 시점(ISO 8601, 생략 시 현재)" },
            includeExpired: { type: "boolean", description: "만료된 과거 기록 포함 여부 (기본 false)" },
            includeScheduled: { type: "boolean", description: "미래 예약 항목 포함 여부 (기본 false)" },
            validity: {
              type: "string",
              enum: ["active", "scheduled", "expired", "all"],
              description: "유효 기간 구분 필터 (기본 현재 유효 항목만)",
            },
            size: { type: "number", minimum: 1, maximum: 20 },
          },
        },
        execute: async (args) => {
          const result = await this.ontology.searchEntities({
            q: typeof args.q === "string" ? args.q : undefined,
            namespace: AssistantToolBuilder.asNamespace(args.namespace),
            domainGroup: AssistantToolBuilder.asSlug(args.domainGroup),
            status: AssistantToolBuilder.asOntologyStatus(args.status),
            pinned: typeof args.pinned === "boolean" ? args.pinned : undefined,
            asOf: typeof args.asOf === "string" && args.asOf.trim() ? args.asOf.trim() : undefined,
            includeExpired: typeof args.includeExpired === "boolean" ? args.includeExpired : undefined,
            includeScheduled:
              typeof args.includeScheduled === "boolean" ? args.includeScheduled : undefined,
            validity: AssistantToolBuilder.asValidityFilter(args.validity),
            size: typeof args.size === "number" ? Math.min(20, Math.max(1, args.size)) : 10,
          });
          return result.items.map((item) => ({
            entityKey: item.entityKey,
            title: item.title,
            summary: item.summary,
            status: item.status,
            domainGroup: item.domainGroup,
            pinned: item.pinned,
            validFrom: item.validFrom,
            validTo: item.validTo,
            sourceChannel: item.sourceChannel,
          }));
        },
      },
      {
        name: "ontology_pinned_summary",
        description: "TBox 헤더와 유효한 핵심(pinned=true) 지식베이스 항목 10~20줄 요약 지도를 조회합니다.",
        source: "core",
        inputJsonSchema: {
          type: "object",
          properties: {
            asOf: { type: "string", description: "기준 시점(ISO 8601, 생략 시 현재)" },
            limit: { type: "number", minimum: 1, maximum: 20, description: "최대 항목 수 (기본 20)" },
          },
        },
        execute: async (args) => {
          const asOf =
            typeof args.asOf === "string" && args.asOf.trim() ? args.asOf.trim() : undefined;
          const limit =
            typeof args.limit === "number" ? Math.min(20, Math.max(1, Math.floor(args.limit))) : 20;
          return this.ontology.getPinnedSummary({ asOf, limit });
        },
      },
      {
        name: "ontology_get",
        description: "레이어 1 온톨로지 엔티티의 상세 속성과 나가는/들어오는 관계를 조회합니다.",
        source: "core",
        inputJsonSchema: {
          type: "object",
          properties: {
            entityKey: { type: "string", description: "예: product.sample-app, policy.no-secrets-in-git" },
          },
          required: ["entityKey"],
        },
        execute: async (args) => {
          const key = String(args.entityKey ?? "").trim();
          const detail = await this.ontology.getEntityByKey(key);
          if (!detail) {
            return { found: false, entityKey: key };
          }
          return {
            found: true,
            entityKey: detail.entityKey,
            title: detail.title,
            summary: detail.summary,
            status: detail.status,
            domainGroup: detail.domainGroup,
            pinned: detail.pinned,
            validFrom: detail.validFrom,
            validTo: detail.validTo,
            sourceChannel: detail.sourceChannel,
            attributes: detail.attributes,
            outgoingRelations: detail.outgoingRelations,
            incomingRelations: detail.incomingRelations,
          };
        },
      },
      {
        name: "ontology_impact",
        description: "특정 레이어 1 엔티티 변경 시 직·간접적으로 영향을 받는 상위 엔티티와 마켓 자산을 추적합니다.",
        source: "core",
        inputJsonSchema: {
          type: "object",
          properties: {
            entityKey: { type: "string", description: "영향도를 분석할 entityKey" },
            maxDepth: { type: "number", minimum: 1, maximum: 5 },
          },
          required: ["entityKey"],
        },
        execute: async (args) => {
          const key = String(args.entityKey ?? "").trim();
          const depth = typeof args.maxDepth === "number" ? Math.min(5, Math.max(1, args.maxDepth)) : 3;
          return this.ontology.analyzeImpact(key, depth);
        },
      },
      {
        name: "catalog_search",
        description: "워크스페이스 플러그인(스킬, 가이드, 승인 MCP, 앱, 번들)을 검색합니다.",
        source: "core",
        inputJsonSchema: {
          type: "object",
          properties: {
            q: { type: "string", description: "검색어" },
            itemType: { type: "string", enum: ["guide", "skill", "mcp", "bundle", "app"] },
            size: { type: "number", minimum: 1, maximum: 20 },
          },
        },
        execute: async (args) => {
          const result = await this.catalog.searchCatalog(
            {
              q: typeof args.q === "string" ? args.q : undefined,
              itemType: AssistantToolBuilder.asCatalogType(args.itemType),
              compatibleWith: "assistant",
              size: typeof args.size === "number" ? Math.min(20, Math.max(1, args.size)) : 10,
            },
            principal,
          );
          return result.items.map((item) => ({
            canonicalKey: item.canonicalKey,
            itemType: item.itemType,
            runtime: item.runtime,
            slug: item.slug,
            title: item.title,
            description: item.description,
            status: item.status,
            tags: item.tags,
          }));
        },
      },
      {
        name: "catalog_get_skill",
        description:
          "플러그인 소속 스킬(pluginSlug+skillSlug) 또는 레거시 단일 스킬(slug)의 SKILL.md 본문과 하위 레퍼런스 파일을 읽습니다(점진적 공개).",
        source: "core",
        inputJsonSchema: {
          type: "object",
          properties: {
            pluginSlug: { type: "string", description: "소속 플러그인 slug (멀티 스킬 패키지 조회 시)" },
            skillSlug: { type: "string", description: "조회할 스킬 폴더 slug" },
            slug: { type: "string", description: "레거시 단일 스킬 slug" },
            relPath: { type: "string", description: "선택 보조 파일 상대 경로 (예: references/guide.md)" },
          },
        },
        execute: async (args) => {
          const pluginSlug = typeof args.pluginSlug === "string" ? args.pluginSlug.trim() : "";
          const skillSlug = typeof args.skillSlug === "string" ? args.skillSlug.trim() : "";
          const legacySlug = typeof args.slug === "string" ? args.slug.trim() : "";
          const relPath = typeof args.relPath === "string" ? args.relPath.trim() : "";

          if (pluginSlug && (skillSlug || legacySlug)) {
            const targetSkillSlug = skillSlug || legacySlug;
            if (relPath) {
              const file = await this.catalog.getPluginSkillFile(
                pluginSlug,
                targetSkillSlug,
                relPath,
                principal,
              );
              if (!file) {
                return { found: false, pluginSlug, skillSlug: targetSkillSlug, relPath };
              }
              if (file.isBinary) {
                return {
                  found: true,
                  pluginSlug,
                  skillSlug: targetSkillSlug,
                  relPath: file.relPath,
                  isBinary: true,
                  mimeType: file.mimeType,
                  sizeBytes: file.sizeBytes,
                  downloadUrl: file.downloadUrl,
                  note: "바이너리 파일은 웹 UI 또는 downloadUrl에서 직접 내려받을 수 있습니다.",
                };
              }
              return file;
            }
            const detail = await this.catalog.getPluginSkillDetail(
              pluginSlug,
              targetSkillSlug,
              principal,
            );
            if (!detail) {
              return { found: false, pluginSlug, skillSlug: targetSkillSlug };
            }
            return {
              found: true,
              pluginSlug: detail.pluginSlug,
              pluginCanonicalKey: detail.pluginCanonicalKey,
              skillSlug: detail.slug,
              title: detail.title,
              description: detail.description,
              deliveryHint: detail.deliveryHint,
              contentBody: detail.contentBody,
              files: detail.files.map((f) => f.relPath),
            };
          }

          const slug = legacySlug || skillSlug;
          if (!slug) {
            return {
              found: false,
              error: "pluginSlug+skillSlug 또는 slug를 지정해 주세요.",
            };
          }
          if (relPath) {
            const file = await this.catalog.getSkillFile(slug, relPath, principal);
            if (!file) return { found: false, slug, relPath };
            if (file.isBinary) {
              return {
                found: true,
                relPath: file.relPath,
                isBinary: true,
                mimeType: file.mimeType,
                sizeBytes: file.sizeBytes,
                downloadUrl: file.downloadUrl,
                note: "바이너리 파일은 웹 UI 또는 downloadUrl에서 직접 내려받을 수 있습니다.",
              };
            }
            return file;
          }
          const detail = await this.catalog.getSkillDetail(slug, principal);
          if (!detail) return { found: false, slug };
          return {
            found: true,
            canonicalKey: detail.canonicalKey,
            title: detail.title,
            description: detail.description,
            contentBody: detail.contentBody,
            files: detail.files.map((f) => f.relPath),
          };
        },
      },
      {
        name: "memory_search",
        description: roomMemoryRoomId
          ? "현재 팀 대화방의 공유 기억에서 관련 항목을 검색합니다(개인 기억과 완전 격리)."
          : "현재 사용자의 개인 장기 기억에서 관련 항목을 검색합니다(본인 전용).",
        source: "core",
        inputJsonSchema: {
          type: "object",
          properties: {
            q: { type: "string", description: "검색 키워드" },
            limit: { type: "number", minimum: 1, maximum: 15 },
          },
          required: ["q"],
        },
        execute: async (args) => {
          const q = String(args.q ?? "").trim();
          const limit = typeof args.limit === "number" ? Math.min(15, Math.max(1, args.limit)) : 8;
          const items = await this.tx.inReadTx(() =>
            roomMemoryRoomId
              ? this.repo.searchRoomMemories(roomMemoryRoomId, q, limit)
              : profileId && profileScope
                ? this.repo.searchMemoriesByProfile({
                    profileId,
                    scope: profileScope,
                    ownerUserId: principal.userId,
                    includeLegacyUnscoped,
                    query: q,
                    limit,
                  })
                : this.repo.searchPersonalMemories(principal.userId, q, limit),
          );
          return items.map((m) => ({
            id: m.id,
            category: m.category,
            importance: m.importance,
            content: m.content,
          }));
        },
      },
      {
        name: "memory_save",
        description: roomMemoryRoomId
          ? "현재 팀 대화방 참여자가 함께 참고할 결정 사항이나 맥락을 방 공유 기억에 저장합니다(개인 기억과 격리)."
          : "사용자의 지속적인 업무 선호·역할·프로젝트 맥락을 장기 기억에 저장합니다.",
        source: "core",
        inputJsonSchema: {
          type: "object",
          properties: {
            category: { type: "string", enum: ["preference", "fact", "workflow", "project"] },
            content: { type: "string", description: "기억할 내용(간결한 한두 문장)" },
            importance: { type: "number", minimum: 1, maximum: 5 },
          },
          required: ["content"],
        },
        execute: async (args) => {
          const content = String(args.content ?? "").trim();
          const category = AssistantToolBuilder.asMemoryCategory(args.category);
          const importance = typeof args.importance === "number" ? args.importance : 3;
          const memory = roomMemoryRoomId
            ? AssistantMemory.createRoomShared({
                id: crypto.randomUUID(),
                roomId: roomMemoryRoomId,
                profileId: profileId ?? null,
                ownerUserId: principal.userId,
                category,
                content,
                importance,
                sourceThreadId: threadId,
                now: this.clock.now(),
              })
            : AssistantMemory.createForBot({
                id: crypto.randomUUID(),
                scope: profileScope === "org" ? "org" : "personal",
                profileId: profileId ?? null,
                ownerUserId: principal.userId,
                category,
                content,
                importance,
                sourceThreadId: threadId,
                now: this.clock.now(),
              });
          await this.tx.inWriteTx(async () => {
            await this.repo.saveMemory(memory);
          });
          return {
            saved: true,
            id: memory.id,
            scope: memory.scope,
            roomId: memory.roomId,
            category: memory.category,
            content: memory.content,
          };
        },
      },
    ];

    if (!includeWriteApprovalTools) {
      return readTools;
    }

    const canDirectKnowledgeWrite =
      principal.role === "owner" || Boolean(principal.permissions?.includes("knowledge.write"));
    const writeTools: AgentRuntimeTool[] = [
      {
        name: "ontology_create",
        description: canDirectKnowledgeWrite
          ? "새 지식베이스 항목(제품·서버·서비스·도메인·계정·시크릿 이름표·정책·역할·용어 등)을 생성·제안합니다. 자동 감지한 내용은 directApply=false(검토 대기 needs-review 초안 승인 카드)로 제출하고, knowledge.write 권한자가 직접 저장을 지시한 경우에만 directApply=true로 즉시 반영할 수 있습니다."
          : "새 지식베이스 항목의 검토 대기(needs-review) 초안을 제안합니다. 즉시 반영되지 않고 사용자 승인 카드가 생성됩니다.",
        source: "core",
        inputJsonSchema: {
          type: "object",
          properties: {
            entityKey: { type: "string", description: "신규 식별자 (예: product.my-app, policy.docs)" },
            domainGroup: {
              type: "string",
              description: "TBox 도메인 그룹 슬러그 (예: hosts, services, domains, products, policies 등)",
            },
            attributes: {
              type: "object",
              description: "도메인 스키마 속성 (시크릿 항목은 이름표만 허용, 실물 값 금지)",
            },
            title: { type: "string", description: "표시 제목 (선택)" },
            summary: { type: "string", description: "한 줄 요약 (선택)" },
            pinned: { type: "boolean", description: "핵심 요약 지도 고정 여부 (선택)" },
            validFrom: { type: "string", description: "적용 시작일 ISO 8601 (선택)" },
            validTo: { type: "string", description: "만료일 ISO 8601 (선택)" },
            status: {
              type: "string",
              enum: ["verified", "inferred", "needs-review"],
              description: "즉시 반영 시 지정할 상태 (권한 없을 시 needs-review만 허용)",
            },
            directApply: {
              type: "boolean",
              description: "knowledge.write 권한자가 직접 저장을 명시적으로 지시했을 때만 true (기본 false)",
            },
            reason: { type: "string", description: "신규 등록 사유" },
          },
          required: ["entityKey", "domainGroup", "attributes", "reason"],
        },
        execute: async (args) => {
          const entityKey = String(args.entityKey ?? "").trim();
          const domainGroup = String(args.domainGroup ?? "").trim();
          const reason = String(args.reason ?? "").trim();
          const attributes =
            typeof args.attributes === "object" && args.attributes !== null && !Array.isArray(args.attributes)
              ? (args.attributes as Record<string, unknown>)
              : {};
          const title = typeof args.title === "string" ? args.title.trim() : undefined;
          const summary = typeof args.summary === "string" ? args.summary.trim() : undefined;
          const pinned = typeof args.pinned === "boolean" ? args.pinned : undefined;
          const validFrom =
            typeof args.validFrom === "string" || args.validFrom === null
              ? args.validFrom
              : undefined;
          const validTo =
            typeof args.validTo === "string" || args.validTo === null
              ? args.validTo
              : undefined;
          const status = AssistantToolBuilder.asOntologyStatus(args.status);

          if (args.directApply === true && canDirectKnowledgeWrite) {
            const created = await this.ontology.createEntity({
              entityKey,
              domainGroup,
              title,
              summary,
              attributes,
              pinned,
              validFrom,
              validTo,
              reason: reason || "직접 지시 즉시 등록",
              actorId: principal.userId,
              directApply: true,
              status,
              sourceChannel: "assistant",
            });
            return {
              applied: true,
              entityKey: created.entityKey,
              status: created.status,
              message: `${created.entityKey} 항목을 즉시 등록했습니다 (${created.status}).`,
            };
          }

          const proposal = {
            toolName: "ontology_create",
            title: `지식베이스 신규 제안: ${entityKey}`,
            summary: reason || `${entityKey} 항목을 검토 대기(needs-review) 초안으로 제안합니다.`,
            toolArgs: {
              entityKey,
              domainGroup,
              title,
              summary,
              attributes,
              pinned,
              validFrom,
              validTo,
              reason,
            },
          };
          if (createExternalApproval) {
            const approvalId = await createExternalApproval(proposal);
            return {
              __coworkApprovalRequired: true,
              approvalId,
              message:
                "사용자 승인 대기 카드를 생성했습니다. 사용자가 승인하면 needs-review 초안으로 등록됩니다.",
            };
          }
          const approval = AssistantApproval.createPending({
            id: crypto.randomUUID(),
            ownerUserId: principal.userId,
            threadId,
            toolName: proposal.toolName,
            title: proposal.title,
            summary: proposal.summary,
            toolArgs: proposal.toolArgs,
            now: this.clock.now(),
          });
          await this.tx.inWriteTx(async () => {
            await this.repo.saveApproval(approval);
          });
          onApprovalCreated(approval);
          return {
            __coworkApprovalRequired: true,
            approvalId: approval.id,
            message:
              "사용자 승인 대기 카드를 생성했습니다. 사용자가 승인하면 needs-review 초안으로 등록됩니다.",
          };
        },
      },
      {
        name: "ontology_propose_change",
        description: canDirectKnowledgeWrite
          ? "지식베이스 항목의 변경을 제안합니다. 기본값(directApply=false)은 원본 verified 항목을 덮어쓰거나 강등하지 않고 kb_proposals 대기 큐에 저장할 승인 카드를 생성하며, knowledge.write 권한자가 직접 저장·수정을 지시한 경우에만 directApply=true로 즉시 반영할 수 있습니다(이력·롤백 동일 기록)."
          : "지식베이스 항목의 변경을 kb_proposals 대기 큐에 제안합니다. 원본 verified 항목은 유지되며 사용자 승인 카드가 생성됩니다.",
        source: "core",
        inputJsonSchema: {
          type: "object",
          properties: {
            entityKey: { type: "string", description: "수정 제안할 엔티티 키" },
            attributesPatch: { type: "object", description: "변경할 속성 키-값 패치" },
            reason: { type: "string", description: "변경 사유" },
            title: { type: "string", description: "표시 제목 수정 (선택)" },
            summary: { type: "string", description: "한 줄 요약 수정 (선택)" },
            directApply: {
              type: "boolean",
              description:
                "knowledge.write 권한자가 직접 저장·수정을 명시적으로 지시했을 때만 true (기본 false, 원본 비파괴 제안)",
            },
            pinned: { type: "boolean", description: "핵심 요약 지도 고정 여부 (선택)" },
            validFrom: { type: "string", description: "적용 시작일 ISO 문자열 (선택)" },
            validTo: { type: "string", description: "만료일 ISO 문자열 (선택)" },
          },
          required: ["entityKey", "attributesPatch", "reason"],
        },
        execute: async (args) => {
          const entityKey = String(args.entityKey ?? "").trim();
          const reason = String(args.reason ?? "").trim();
          const attributesPatch =
            typeof args.attributesPatch === "object" && args.attributesPatch !== null
              ? (args.attributesPatch as Record<string, unknown>)
              : {};
          const title = typeof args.title === "string" ? args.title.trim() : undefined;
          const summary = typeof args.summary === "string" ? args.summary.trim() : undefined;
          const pinned = typeof args.pinned === "boolean" ? args.pinned : undefined;
          const validFrom =
            typeof args.validFrom === "string" || args.validFrom === null
              ? args.validFrom
              : undefined;
          const validTo =
            typeof args.validTo === "string" || args.validTo === null
              ? args.validTo
              : undefined;

          if (args.directApply === true && canDirectKnowledgeWrite) {
            const applied = await this.ontology.proposeChange({
              entityKey,
              attributesPatch,
              reason: reason || "직접 지시 즉시 반영",
              actorId: principal.userId,
              directApply: true,
              title,
              summary,
              pinned,
              validFrom,
              validTo,
              sourceChannel: "assistant",
            });
            return {
              applied: true,
              entityKey: applied.entityKey,
              revisionNo: applied.revisionNo,
              status: applied.status,
              proposalId: applied.proposalId,
              proposalStatus: applied.proposalStatus,
              message: `${applied.entityKey} 항목을 즉시 반영했습니다 (리비전 #${applied.revisionNo}, 롤백 가능).`,
            };
          }

          const proposal = {
            toolName: "ontology_propose_change",
            title: `지식베이스 변경 제안: ${entityKey}`,
            summary:
              reason ||
              `${entityKey} 변경안을 대기 큐(kb_proposals)에 제안합니다. 원본은 유지됩니다.`,
            toolArgs: {
              entityKey,
              attributesPatch,
              reason,
              title,
              summary,
              pinned,
              validFrom,
              validTo,
            },
          };
          if (createExternalApproval) {
            const approvalId = await createExternalApproval(proposal);
            return {
              __coworkApprovalRequired: true,
              approvalId,
              message:
                "사용자 승인 대기 카드를 생성했습니다. 승인하면 원본을 유지한 채 변경 제안 큐(kb_proposals)에 등록됩니다.",
            };
          }
          const approval = AssistantApproval.createPending({
            id: crypto.randomUUID(),
            ownerUserId: principal.userId,
            threadId,
            toolName: proposal.toolName,
            title: proposal.title,
            summary: proposal.summary,
            toolArgs: proposal.toolArgs,
            now: this.clock.now(),
          });
          await this.tx.inWriteTx(async () => {
            await this.repo.saveApproval(approval);
          });
          onApprovalCreated(approval);
          return {
            __coworkApprovalRequired: true,
            approvalId: approval.id,
            message:
              "사용자 승인 대기 카드를 생성했습니다. 승인하면 원본을 유지한 채 변경 제안 큐(kb_proposals)에 등록됩니다.",
          };
        },
      },
      {
        name: "ontology_supersede",
        description: canDirectKnowledgeWrite
          ? "기존 지식베이스 항목을 덮어쓰지 않고 만료일(validTo)로 마감한 뒤 신규 항목(validFrom)으로 무중단 교체합니다. knowledge.write 권한자가 직접 교체를 지시한 경우 directApply=true로 즉시 반영하며, 기본값은 승인 카드를 생성합니다."
          : "기존 지식베이스 항목의 무중단 교체를 요청합니다. knowledge.write 권한이 필요하며 즉시 반영되지 않고 승인 카드가 생성됩니다.",
        source: "core",
        inputJsonSchema: {
          type: "object",
          properties: {
            oldEntityKey: { type: "string", description: "만료 마감할 기존 항목 식별자" },
            newEntityKey: { type: "string", description: "새로 연결할 항목 식별자" },
            domainGroup: { type: "string", description: "생략 시 기존 항목 도메인 그룹 상속" },
            title: { type: "string", description: "신규 항목 표시 제목 (선택)" },
            summary: { type: "string", description: "신규 항목 요약 (선택)" },
            attributes: { type: "object", description: "신규 항목 속성" },
            effectiveFrom: { type: "string", description: "교체 적용일 ISO 8601 (생략 시 현재)" },
            validTo: { type: "string", description: "신규 항목 만료일 ISO 8601 (선택)" },
            pinned: { type: "boolean", description: "신규 항목 핵심 고정 여부 (생략 시 기존 값 상속)" },
            directApply: {
              type: "boolean",
              description: "knowledge.write 권한자가 직접 교체를 명시적으로 지시했을 때만 true (기본 false)",
            },
            reason: { type: "string", description: "교체 사유" },
          },
          required: ["oldEntityKey", "newEntityKey", "attributes", "reason"],
        },
        execute: async (args) => {
          const oldEntityKey = String(args.oldEntityKey ?? "").trim();
          const newEntityKey = String(args.newEntityKey ?? "").trim();
          const domainGroup = AssistantToolBuilder.asSlug(args.domainGroup);
          const title = typeof args.title === "string" ? args.title.trim() : undefined;
          const summary = typeof args.summary === "string" ? args.summary.trim() : undefined;
          const attributes =
            typeof args.attributes === "object" && args.attributes !== null && !Array.isArray(args.attributes)
              ? (args.attributes as Record<string, unknown>)
              : {};
          const effectiveFrom =
            typeof args.effectiveFrom === "string" && args.effectiveFrom.trim()
              ? args.effectiveFrom.trim()
              : undefined;
          const validTo =
            typeof args.validTo === "string" || args.validTo === null
              ? args.validTo
              : undefined;
          const pinned = typeof args.pinned === "boolean" ? args.pinned : undefined;
          const reason = String(args.reason ?? "").trim();

          if (args.directApply === true && canDirectKnowledgeWrite) {
            const superseded = await this.ontology.supersedeEntity({
              oldEntityKey,
              newEntityKey,
              domainGroup,
              title,
              summary,
              attributes,
              effectiveFrom,
              validTo,
              pinned,
              reason: reason || "직접 지시 무중단 교체",
              actorId: principal.userId,
              directApply: true,
              sourceChannel: "assistant",
            });
            return {
              applied: true,
              supersededEntityKey: superseded.supersededEntityKey,
              supersededValidTo: superseded.supersededValidTo,
              createdEntity: superseded.createdEntity,
              message: `${superseded.supersededEntityKey} 항목을 마감하고 ${superseded.createdEntity.entityKey} 항목으로 교체했습니다.`,
            };
          }

          const proposal = {
            toolName: "ontology_supersede",
            title: `지식베이스 교체 요청: ${oldEntityKey} → ${newEntityKey}`,
            summary: reason || `${oldEntityKey} 항목을 마감하고 ${newEntityKey} 항목으로 교체합니다.`,
            toolArgs: {
              oldEntityKey,
              newEntityKey,
              domainGroup,
              title,
              summary,
              attributes,
              effectiveFrom,
              validTo,
              pinned,
              reason,
            },
          };
          if (createExternalApproval) {
            const approvalId = await createExternalApproval(proposal);
            return {
              __coworkApprovalRequired: true,
              approvalId,
              message:
                "지식베이스 교체 승인 대기 카드를 생성했습니다. 권한자가 승인하면 기존 항목을 마감하고 신규 항목으로 교체합니다.",
            };
          }
          const approval = AssistantApproval.createPending({
            id: crypto.randomUUID(),
            ownerUserId: principal.userId,
            threadId,
            toolName: proposal.toolName,
            title: proposal.title,
            summary: proposal.summary,
            toolArgs: proposal.toolArgs,
            now: this.clock.now(),
          });
          await this.tx.inWriteTx(async () => {
            await this.repo.saveApproval(approval);
          });
          onApprovalCreated(approval);
          return {
            __coworkApprovalRequired: true,
            approvalId: approval.id,
            message:
              "지식베이스 교체 승인 대기 카드를 생성했습니다. 권한자가 승인하면 기존 항목을 마감하고 신규 항목으로 교체합니다.",
          };
        },
      },
      {
        name: "feed_publish_post",
        description:
          "Cowork 팀 피드 홈에 에이전트 보고서 또는 요약 소식을 게시합니다. 즉시 게시되지 않고 사용자 승인 카드가 생성됩니다.",
        source: "core",
        inputJsonSchema: {
          type: "object",
          properties: {
            title: { type: "string", description: "게시물 제목" },
            body: { type: "string", description: "게시물 본문" },
            entityRefs: {
              type: "array",
              items: { type: "string" },
              description: "연결할 레이어 1 entityKey 목록",
            },
            tags: { type: "array", items: { type: "string" } },
          },
          required: ["title", "body"],
        },
        execute: async (args) => {
          const title = String(args.title ?? "").trim();
          const body = String(args.body ?? "").trim();
          const entityRefs = Array.isArray(args.entityRefs)
            ? args.entityRefs.map((x) => String(x))
            : [];
          const tags = Array.isArray(args.tags) ? args.tags.map((x) => String(x)) : [];

          const proposal = {
            toolName: "feed_publish_post",
            title: `피드 게시 요청: ${title || "(제목 없음)"}`,
            summary: body.slice(0, 220),
            toolArgs: { title, body, entityRefs, tags },
          };
          if (createExternalApproval) {
            const approvalId = await createExternalApproval(proposal);
            return {
              __coworkApprovalRequired: true,
              approvalId,
              message:
                "피드 게시 승인 대기 카드를 생성했습니다. 사용자가 승인하면 팀 피드에 게시됩니다.",
            };
          }

          const approval = AssistantApproval.createPending({
            id: crypto.randomUUID(),
            ownerUserId: principal.userId,
            threadId,
            toolName: proposal.toolName,
            title: proposal.title,
            summary: proposal.summary,
            toolArgs: proposal.toolArgs,
            now: this.clock.now(),
          });
          await this.tx.inWriteTx(async () => {
            await this.repo.saveApproval(approval);
          });
          onApprovalCreated(approval);
          return {
            __coworkApprovalRequired: true,
            approvalId: approval.id,
            message: "피드 게시 승인 대기 카드를 생성했습니다. 사용자가 승인하면 팀 피드에 게시됩니다.",
          };
        },
      },
    ];

    const isAdmin = principal.role === "owner" || principal.role === "admin";
    const adminWriteTools: AgentRuntimeTool[] = isAdmin
      ? [
          {
            name: "workspace_update_branding",
            description:
              "워크스페이스 이름이나 소개 문구(태그라인) 변경을 요청합니다. 즉시 반영되지 않고 관리자 승인 카드가 생성됩니다.",
            source: "core",
            inputJsonSchema: {
              type: "object",
              properties: {
                name: { type: "string", description: "새 워크스페이스 이름 (1~40자)" },
                tagline: { type: "string", description: "새 소개 문구 (최대 120자)" },
                reason: { type: "string", description: "변경 사유" },
              },
            },
            execute: async (args) => {
              const name = typeof args.name === "string" ? args.name.trim() : undefined;
              const tagline = typeof args.tagline === "string" ? args.tagline.trim() : undefined;
              const reason = typeof args.reason === "string" ? args.reason.trim() : "";
              const summaryParts = [
                name ? `이름 → "${name}"` : "",
                tagline !== undefined ? `소개 → "${tagline}"` : "",
                reason ? `(${reason})` : "",
              ].filter(Boolean);
              const proposal = {
                toolName: "workspace_update_branding",
                title: "워크스페이스 브랜딩 변경 요청",
                summary: summaryParts.join(" · ") || "워크스페이스 기본 정보를 변경합니다.",
                toolArgs: { name, tagline, reason },
              };
              if (createExternalApproval) {
                const approvalId = await createExternalApproval(proposal);
                return {
                  __coworkApprovalRequired: true,
                  approvalId,
                  message: "워크스페이스 브랜딩 변경 승인 카드를 생성했습니다. 승인하면 바로 반영됩니다.",
                };
              }
              const approval = AssistantApproval.createPending({
                id: crypto.randomUUID(),
                ownerUserId: principal.userId,
                threadId,
                toolName: proposal.toolName,
                title: proposal.title,
                summary: proposal.summary,
                toolArgs: proposal.toolArgs,
                now: this.clock.now(),
              });
              await this.tx.inWriteTx(async () => {
                await this.repo.saveApproval(approval);
              });
              onApprovalCreated(approval);
              return {
                __coworkApprovalRequired: true,
                approvalId: approval.id,
                message: "워크스페이스 브랜딩 변경 승인 카드를 생성했습니다. 승인하면 바로 반영됩니다.",
              };
            },
          },
          {
            name: "agent_update_profile",
            description:
              "조직 에이전트의 이름·설명·지침·기본 모델 변경을 요청합니다. 즉시 반영되지 않고 관리자 승인 카드가 생성됩니다.",
            source: "core",
            inputJsonSchema: {
              type: "object",
              properties: {
                botId: { type: "string", description: "대상 에이전트 ID (workspace_overview로 확인)" },
                name: { type: "string", description: "새 이름" },
                description: { type: "string", description: "새 설명" },
                systemInstructions: { type: "string", description: "새 시스템 지침" },
                preferredModel: { type: "string", description: "새 모델 ID" },
                reason: { type: "string", description: "변경 사유" },
              },
              required: ["botId"],
            },
            execute: async (args) => {
              const botId = String(args.botId ?? "").trim();
              const name = typeof args.name === "string" ? args.name.trim() : undefined;
              const description = typeof args.description === "string" ? args.description.trim() : undefined;
              const systemInstructions =
                typeof args.systemInstructions === "string" ? args.systemInstructions.trim() : undefined;
              const preferredModel =
                typeof args.preferredModel === "string" ? args.preferredModel.trim() : undefined;
              const reason = typeof args.reason === "string" ? args.reason.trim() : "";
              const summaryParts = [
                name ? `이름 → "${name}"` : "",
                description !== undefined ? `설명 변경` : "",
                systemInstructions !== undefined ? `지침 변경` : "",
                preferredModel ? `모델 → ${preferredModel}` : "",
                reason ? `(${reason})` : "",
              ].filter(Boolean);
              const proposal = {
                toolName: "agent_update_profile",
                title: "에이전트 설정 변경 요청",
                summary: summaryParts.join(" · ") || `에이전트(${botId}) 설정을 변경합니다.`,
                toolArgs: { botId, name, description, systemInstructions, preferredModel, reason },
              };
              if (createExternalApproval) {
                const approvalId = await createExternalApproval(proposal);
                return {
                  __coworkApprovalRequired: true,
                  approvalId,
                  message: "에이전트 설정 변경 승인 카드를 생성했습니다. 승인하면 바로 반영됩니다.",
                };
              }
              const approval = AssistantApproval.createPending({
                id: crypto.randomUUID(),
                ownerUserId: principal.userId,
                threadId,
                toolName: proposal.toolName,
                title: proposal.title,
                summary: proposal.summary,
                toolArgs: proposal.toolArgs,
                now: this.clock.now(),
              });
              await this.tx.inWriteTx(async () => {
                await this.repo.saveApproval(approval);
              });
              onApprovalCreated(approval);
              return {
                __coworkApprovalRequired: true,
                approvalId: approval.id,
                message: "에이전트 설정 변경 승인 카드를 생성했습니다. 승인하면 바로 반영됩니다.",
              };
            },
          },
        ]
      : [];

    return [...readTools, ...writeTools, ...adminWriteTools];
  }

  buildMcpToolSearchTools(
    mcpTools: ReadonlyArray<AgentRuntimeTool>,
    serverKeyByCanonicalKey?: ReadonlyMap<string, string>,
  ): AgentRuntimeTool[] {
    const resolveServerKey = (tool: AgentRuntimeTool): string => {
      if (tool.targetCanonicalKey && serverKeyByCanonicalKey) {
        return serverKeyByCanonicalKey.get(tool.targetCanonicalKey) ?? tool.targetCanonicalKey;
      }
      return tool.targetCanonicalKey ?? "default";
    };

    return [
      {
        name: "search_plugin_tools",
        description:
          "컨텍스트 예산 보호로 지연 로딩(Tool Search)된 원격 MCP 도구를 키워드로 검색해 스키마를 조회합니다.",
        source: "core",
        inputJsonSchema: {
          type: "object",
          properties: {
            query: { type: "string", description: "검색 키워드 (비어 있으면 상위 도구 목록 반환)" },
            limit: { type: "number", minimum: 1, maximum: 30 },
          },
        },
        execute: async (args) => {
          const query = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
          const limit =
            typeof args.limit === "number" ? Math.min(30, Math.max(1, Math.floor(args.limit))) : 15;
          const matched = query
            ? mcpTools.filter((tool) => {
                const serverKey = resolveServerKey(tool).toLowerCase();
                const haystack = `${tool.name} ${tool.rawName ?? ""} ${tool.description} ${serverKey}`.toLowerCase();
                return haystack.includes(query);
              })
            : [...mcpTools];
          const sliced = matched.slice(0, limit);
          return {
            totalTools: mcpTools.length,
            matchedCount: matched.length,
            tools: sliced.map((tool) => ({
              serverKey: resolveServerKey(tool),
              toolName: tool.name,
              rawName: tool.rawName ?? tool.name,
              description: tool.description,
              isWrite: Boolean(tool.isWrite),
              inputJsonSchema: tool.inputJsonSchema,
            })),
          };
        },
      },
      {
        name: "call_plugin_tool",
        description:
          "search_plugin_tools로 확인한 원격 MCP 도구를 serverKey·toolName·args로 실행합니다.",
        source: "core",
        inputJsonSchema: {
          type: "object",
          properties: {
            serverKey: { type: "string", description: "도구가 속한 서버 키 또는 canonicalKey (선택)" },
            toolName: { type: "string", description: "실행할 toolName 또는 rawName" },
            args: { type: "object", description: "도구 입력 인자 객체" },
          },
          required: ["toolName"],
        },
        execute: async (args) => {
          const serverKey = typeof args.serverKey === "string" ? args.serverKey.trim().toLowerCase() : "";
          const toolName = typeof args.toolName === "string" ? args.toolName.trim() : "";
          const toolArgs =
            typeof args.args === "object" && args.args !== null && !Array.isArray(args.args)
              ? (args.args as Record<string, unknown>)
              : {};

          const matched = mcpTools.find((tool) => {
            const nameMatches =
              tool.name === toolName || (tool.rawName !== undefined && tool.rawName === toolName);
            if (!nameMatches) return false;
            if (!serverKey) return true;
            const resolvedKey = resolveServerKey(tool).toLowerCase();
            return (
              resolvedKey === serverKey ||
              (tool.targetCanonicalKey?.toLowerCase() ?? "") === serverKey
            );
          });

          if (!matched) {
            return {
              found: false,
              serverKey: serverKey || null,
              toolName,
              message:
                "요청한 MCP 도구를 찾지 못했습니다. search_plugin_tools로 정확한 도구 이름을 먼저 확인하세요.",
            };
          }

          return matched.execute(toolArgs);
        },
      },
    ];
  }

  async executeApprovedTool(
    principal: AuthPrincipal,
    approval: AssistantApproval,
  ): Promise<string> {
    const args = approval.toolArgs;

    if (approval.toolName === "ontology_create") {
      const entityKey = String(args.entityKey ?? "").trim();
      const domainGroup = String(args.domainGroup ?? "").trim();
      const reason = String(args.reason ?? "에이전트 승인 신규 제안").trim();
      const attributes =
        typeof args.attributes === "object" && args.attributes !== null && !Array.isArray(args.attributes)
          ? (args.attributes as Record<string, unknown>)
          : {};
      const res = await this.ontology.createEntity({
        entityKey,
        domainGroup,
        title: typeof args.title === "string" ? args.title : undefined,
        summary: typeof args.summary === "string" ? args.summary : undefined,
        attributes,
        pinned: typeof args.pinned === "boolean" ? args.pinned : undefined,
        validFrom:
          typeof args.validFrom === "string" || args.validFrom === null
            ? args.validFrom
            : undefined,
        validTo:
          typeof args.validTo === "string" || args.validTo === null
            ? args.validTo
            : undefined,
        reason,
        actorId: principal.userId,
        directApply: false,
        sourceChannel: "assistant",
      });
      return `${res.entityKey} (${res.status}) 신규 초안 등록 완료`;
    }

    if (approval.toolName === "ontology_propose_change") {
      const entityKey = String(args.entityKey ?? "").trim();
      const reason = String(args.reason ?? "에이전트 승인 제안").trim();
      const attributesPatch =
        typeof args.attributesPatch === "object" && args.attributesPatch !== null
          ? (args.attributesPatch as Record<string, unknown>)
          : {};
      const res = await this.ontology.proposeChange({
        entityKey,
        attributesPatch,
        reason,
        actorId: principal.userId,
        directApply: false,
        title: typeof args.title === "string" ? args.title : undefined,
        summary: typeof args.summary === "string" ? args.summary : undefined,
        pinned: typeof args.pinned === "boolean" ? args.pinned : undefined,
        validFrom:
          typeof args.validFrom === "string" || args.validFrom === null
            ? args.validFrom
            : undefined,
        validTo:
          typeof args.validTo === "string" || args.validTo === null
            ? args.validTo
            : undefined,
        sourceChannel: "assistant",
      });
      if (res.proposalId) {
        return `${res.entityKey} 변경 제안 등록 완료 (제안 ID: ${res.proposalId}, 원본 ${res.status} 유지)`;
      }
      return `${res.entityKey} 리비전 #${res.revisionNo} (${res.status}) 초안 등록 완료`;
    }

    if (approval.toolName === "ontology_supersede") {
      const canDirectKnowledgeWrite =
        principal.role === "owner" || Boolean(principal.permissions?.includes("knowledge.write"));
      if (!canDirectKnowledgeWrite) {
        throw new Error("지식베이스 교체는 'knowledge.write' 권한이 있는 사용자만 승인할 수 있습니다.");
      }
      const oldEntityKey = String(args.oldEntityKey ?? "").trim();
      const newEntityKey = String(args.newEntityKey ?? "").trim();
      const attributes =
        typeof args.attributes === "object" && args.attributes !== null && !Array.isArray(args.attributes)
          ? (args.attributes as Record<string, unknown>)
          : {};
      const res = await this.ontology.supersedeEntity({
        oldEntityKey,
        newEntityKey,
        domainGroup: AssistantToolBuilder.asSlug(args.domainGroup),
        title: typeof args.title === "string" ? args.title : undefined,
        summary: typeof args.summary === "string" ? args.summary : undefined,
        attributes,
        effectiveFrom: typeof args.effectiveFrom === "string" ? args.effectiveFrom : undefined,
        validTo:
          typeof args.validTo === "string" || args.validTo === null
            ? args.validTo
            : undefined,
        pinned: typeof args.pinned === "boolean" ? args.pinned : undefined,
        reason: String(args.reason ?? "에이전트 승인 교체").trim(),
        actorId: principal.userId,
        directApply: true,
        sourceChannel: "assistant",
      });
      return `${res.supersededEntityKey} 마감 → ${res.createdEntity.entityKey} 교체 완료`;
    }

    if (approval.toolName === "feed_publish_post") {
      const title = String(args.title ?? "").trim();
      const body = String(args.body ?? "").trim();
      const entityRefs = Array.isArray(args.entityRefs)
        ? args.entityRefs.map((x) => String(x))
        : [];
      const tags = Array.isArray(args.tags) ? args.tags.map((x) => String(x)) : [];

      const res = await this.feed.publishSystemPost({
        authorType: "agent",
        authorName: "Cowork 에이전트",
        authorHandle: `@assistant-${principal.email.split("@")[0] ?? "user"}`,
        authorAvatarStyle: "pastel",
        authorBadge: "에이전트 보고",
        postKind: "agent_report",
        visibility: "org",
        title,
        body,
        entityRefs,
        tags,
      });
      return `피드 게시 완료 (ID: ${res.id})`;
    }

    if (approval.toolName === "workspace_update_branding") {
      if (principal.role !== "owner" && principal.role !== "admin") {
        throw new Error("워크스페이스 브랜딩 변경은 관리자만 승인할 수 있습니다.");
      }
      if (!this.branding) {
        throw new Error("브랜딩 서비스를 사용할 수 없습니다.");
      }
      const updated = await this.branding.updateBranding(principal, {
        name: typeof args.name === "string" ? args.name : undefined,
        tagline: typeof args.tagline === "string" ? args.tagline : undefined,
      });
      return `워크스페이스 브랜딩 변경 완료 (${updated.name})`;
    }

    if (approval.toolName === "agent_update_profile") {
      if (principal.role !== "owner" && principal.role !== "admin") {
        throw new Error("에이전트 설정 변경은 관리자만 승인할 수 있습니다.");
      }
      const botId = String(args.botId ?? "").trim();
      const target = await this.tx.inReadTx(() => this.repo.findProfileById(botId));
      if (!target || target.scope === "personal") {
        throw new Error("대상 조직 에이전트를 찾을 수 없습니다.");
      }
      target.update({
        name: typeof args.name === "string" ? args.name : undefined,
        description: typeof args.description === "string" ? args.description : undefined,
        systemInstructions:
          typeof args.systemInstructions === "string" ? args.systemInstructions : undefined,
        preferredModel:
          typeof args.preferredModel === "string" ? args.preferredModel : undefined,
        now: this.clock.now(),
      });
      await this.tx.inWriteTx(() => this.repo.saveProfile(target));
      return `에이전트('${target.name}') 설정 변경 완료`;
    }

    throw new Error(`지원하지 않는 승인 도구입니다: ${approval.toolName}`);
  }

  private static asNamespace(value: unknown): string | undefined {
    return AssistantToolBuilder.asSlug(value);
  }

  private static asSlug(value: unknown): string | undefined {
    if (typeof value !== "string") return undefined;
    const trimmed = value.trim().toLowerCase();
    return /^[a-z0-9][a-z0-9_-]*$/.test(trimmed) ? trimmed : undefined;
  }

  private static asOntologyStatus(
    value: unknown,
  ): "verified" | "inferred" | "needs-review" | undefined {
    if (value === "verified" || value === "inferred" || value === "needs-review") {
      return value;
    }
    return undefined;
  }

  private static asValidityFilter(
    value: unknown,
  ): "active" | "scheduled" | "expired" | "all" | undefined {
    if (value === "active" || value === "scheduled" || value === "expired" || value === "all") {
      return value;
    }
    return undefined;
  }

  private static asCatalogType(
    value: unknown,
  ): "guide" | "skill" | "mcp" | "bundle" | "app" | undefined {
    if (
      value === "guide" ||
      value === "skill" ||
      value === "mcp" ||
      value === "bundle" ||
      value === "app"
    ) {
      return value;
    }
    return undefined;
  }

  private static asMemoryCategory(value: unknown): AssistantMemoryCategory {
    if (
      value === "preference" ||
      value === "fact" ||
      value === "workflow" ||
      value === "project"
    ) {
      return value;
    }
    return "fact";
  }
}

export interface CoreToolBuildParams {
  principal: AuthPrincipal;
  threadId: string;
  profileId?: string;
  profileScope?: "personal" | "team" | "org";
  includeLegacyUnscoped?: boolean;
  includeWriteApprovalTools?: boolean;
  roomMemoryRoomId?: string | null;
  createExternalApproval?: (proposal: {
    toolName: string;
    title: string;
    summary: string;
    toolArgs: Record<string, unknown>;
  }) => Promise<string>;
  onApprovalCreated: (approval: AssistantApproval) => void;
}
