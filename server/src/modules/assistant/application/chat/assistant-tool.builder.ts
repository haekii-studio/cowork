import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { CATALOG_FACADE_TOKEN, type CatalogFacade } from "../../../catalog";
import { FEED_FACADE_TOKEN, type FeedFacade } from "../../../feed";
import type { AuthPrincipal } from "../../../identity";
import { ONTOLOGY_FACADE_TOKEN, type OntologyFacade } from "../../../ontology";
import type { AssistantMemoryCategory } from "../../assistant.facade";
import type { AgentRuntimeTool } from "../../domain/agent-runtime.port";
import { ASSISTANT_REPOSITORY, type AssistantRepository } from "../../domain/assistant.repository";
import { AssistantMemory } from "../../domain/memory/assistant-memory";
import { AssistantApproval } from "../../domain/thread/assistant-approval";

/**
 * 개인 비서가 사용하는 내부 코어 도구(*Facade 직접 호출)와 2단계 승인 쓰기 도구를 조립합니다.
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
        name: "ontology_search",
        description: "회사 레이어 1 온톨로지(제품·인프라·정책·역할·용어·시크릿 위치표)를 키워드나 네임스페이스로 검색합니다.",
        source: "core",
        inputJsonSchema: {
          type: "object",
          properties: {
            q: { type: "string", description: "검색 키워드" },
            namespace: {
              type: "string",
              enum: ["infra", "secret", "product", "policy", "role", "glossary", "hr"],
            },
            size: { type: "number", minimum: 1, maximum: 20 },
          },
        },
        execute: async (args) => {
          const result = await this.ontology.searchEntities({
            q: typeof args.q === "string" ? args.q : undefined,
            namespace: AssistantToolBuilder.asNamespace(args.namespace),
            size: typeof args.size === "number" ? Math.min(20, Math.max(1, args.size)) : 10,
          });
          return result.items.map((item) => ({
            entityKey: item.entityKey,
            title: item.title,
            summary: item.summary,
            status: item.status,
            domainGroup: item.domainGroup,
          }));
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
        description: "레이어 2 마켓스토어의 에이전트 스킬, 승인 MCP, 번들을 검색합니다.",
        source: "core",
        inputJsonSchema: {
          type: "object",
          properties: {
            q: { type: "string", description: "검색어" },
            itemType: { type: "string", enum: ["guide", "skill", "mcp", "bundle"] },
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
        description: "스킬의 본문(SKILL.md) 또는 보조 레퍼런스 파일을 읽습니다(점진적 공개).",
        source: "core",
        inputJsonSchema: {
          type: "object",
          properties: {
            slug: { type: "string", description: "스킬 slug" },
            relPath: { type: "string", description: "선택 보조 파일 상대 경로 (예: references/guide.md)" },
          },
          required: ["slug"],
        },
        execute: async (args) => {
          const slug = String(args.slug ?? "").trim();
          const relPath = typeof args.relPath === "string" ? args.relPath.trim() : "";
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

    const writeTools: AgentRuntimeTool[] = [
      {
        name: "ontology_propose_change",
        description:
          "레이어 1 온톨로지 엔티티의 변경 초안(needs-review)을 제안합니다. 즉시 반영되지 않고 사용자 승인 카드가 생성됩니다.",
        source: "core",
        inputJsonSchema: {
          type: "object",
          properties: {
            entityKey: { type: "string", description: "수정 제안할 엔티티 키" },
            attributesPatch: { type: "object", description: "변경할 속성 키-값 패치" },
            reason: { type: "string", description: "변경 사유" },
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
          const proposal = {
            toolName: "ontology_propose_change",
            title: `온톨로지 초안 제안: ${entityKey}`,
            summary: reason || `${entityKey} 속성을 검토 대기(needs-review) 초안으로 제안합니다.`,
            toolArgs: { entityKey, attributesPatch, reason },
          };
          if (createExternalApproval) {
            const approvalId = await createExternalApproval(proposal);
            return {
              __coworkApprovalRequired: true,
              approvalId,
              message:
                "사용자 승인 대기 카드를 생성했습니다. 사용자가 승인 버튼을 누르면 needs-review 초안이 등록됩니다.",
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
              "사용자 승인 대기 카드를 생성했습니다. 사용자가 승인 버튼을 누르면 needs-review 초안이 등록됩니다.",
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

    return [...readTools, ...writeTools];
  }

  async executeApprovedTool(
    principal: AuthPrincipal,
    approval: AssistantApproval,
  ): Promise<string> {
    const args = approval.toolArgs;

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
      });
      return `${res.entityKey} 리비전 #${res.revisionNo} (${res.status}) 초안 등록 완료`;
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

    throw new Error(`지원하지 않는 승인 도구입니다: ${approval.toolName}`);
  }

  private static asNamespace(
    value: unknown,
  ): "infra" | "secret" | "product" | "policy" | "role" | "glossary" | "hr" | undefined {
    const valid = new Set(["infra", "secret", "product", "policy", "role", "glossary", "hr"]);
    return typeof value === "string" && valid.has(value)
      ? (value as "infra" | "secret" | "product" | "policy" | "role" | "glossary" | "hr")
      : undefined;
  }

  private static asCatalogType(value: unknown): "guide" | "skill" | "mcp" | "bundle" | undefined {
    if (value === "guide" || value === "skill" || value === "mcp" || value === "bundle") {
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
