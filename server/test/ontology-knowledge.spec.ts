import "reflect-metadata";
import { describe, expect, it } from "vitest";
import { FixedClock } from "../src/shared/domain/clock";
import { DomainRuleViolation } from "../src/shared/domain/domain-rule-violation";
import { BusinessException } from "../src/shared/error/business-exception";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { REQUIRED_PERMISSIONS_KEY, REQUIRED_SCOPE_KEY } from "../src/modules/identity/application/auth.decorators";
import type { AuthPrincipal } from "../src/modules/identity";
import { OntologyController } from "../src/modules/ontology/application/ontology.controller";
import type { OntologyQuery } from "../src/modules/ontology/application/ontology.query";
import { OntologyService } from "../src/modules/ontology/application/ontology.service";
import { KbProposalController } from "../src/modules/ontology/application/proposal/kb-proposal.controller";
import { KbProposalService } from "../src/modules/ontology/application/proposal/kb-proposal.service";
import { KbSchemaController } from "../src/modules/ontology/application/schema/kb-schema.controller";
import { KbSchemaService } from "../src/modules/ontology/application/schema/kb-schema.service";
import { OntologyNode } from "../src/modules/ontology/domain/ontology-node";
import {
  buildPinnedSummaryMarkdown,
  classifyValidity,
  computeSupersedeWindow,
  detectKnowledgeReviewCandidates,
  isEntityValidAt,
} from "../src/modules/ontology/domain/ontology-temporal.policy";
import type {
  OntologyRepository,
  RevisionInsertInput,
} from "../src/modules/ontology/domain/ontology.repository";
import { KbProposal } from "../src/modules/ontology/domain/proposal/kb-proposal";
import type { KbProposalRepository } from "../src/modules/ontology/domain/proposal/kb-proposal.repository";
import { KbConstraint } from "../src/modules/ontology/domain/schema/kb-constraint";
import { KbEntityType } from "../src/modules/ontology/domain/schema/kb-entity-type";
import { KbRelationType } from "../src/modules/ontology/domain/schema/kb-relation-type";
import type { KbSchemaRepository } from "../src/modules/ontology/domain/schema/kb-schema.repository";
import { ExternalImpactRegistry } from "../src/modules/ontology/external-impact.registry";
import type { KnowledgeActorSummary, KnowledgeProposalView } from "../src/modules/ontology";

const BASE_NOW = new Date("2026-12-29T00:00:00.000Z");

function toActor(id: string | null): KnowledgeActorSummary | null {
  if (!id) return null;
  return {
    id,
    displayName: `사용자-${id}`,
    avatarUrl: null,
    avatarStyle: "3d",
    avatarMember: null,
    avatarBgColor: null,
  };
}

function createInMemoryHarness() {
  const nodes = new Map<string, OntologyNode>();
  const revisions: RevisionInsertInput[] = [];
  const proposals = new Map<string, KbProposal>();
  const entityTypes = new Map<string, KbEntityType>([
    [
      "services",
      KbEntityType.create({
        slug: "services",
        namespace: "service",
        label: "서비스",
        keyPrefix: "service.",
        isCore: true,
        requiredFields: ["name"],
        now: BASE_NOW,
      }),
    ],
    [
      "products",
      KbEntityType.create({
        slug: "products",
        namespace: "product",
        label: "제품",
        keyPrefix: "product.",
        isCore: true,
        requiredFields: ["name", "repo", "visibility"],
        now: BASE_NOW,
      }),
    ],
    [
      "secrets",
      KbEntityType.create({
        slug: "secrets",
        namespace: "secret",
        label: "보안 키",
        keyPrefix: "secret.",
        isCore: true,
        requiredFields: ["env", "stored_in"],
        invariantCode: "secret_no_raw_value",
        now: BASE_NOW,
      }),
    ],
    [
      "policies",
      KbEntityType.create({
        slug: "policies",
        namespace: "policy",
        label: "정책",
        keyPrefix: "policy.",
        isCore: true,
        requiredFields: ["title", "rule"],
        now: BASE_NOW,
      }),
    ],
    [
      "domains",
      KbEntityType.create({
        slug: "domains",
        namespace: "infra",
        label: "도메인",
        keyPrefix: "infra.domain.",
        isCore: true,
        requiredFields: ["domain", "provider"],
        now: BASE_NOW,
      }),
    ],
    [
      "roles",
      KbEntityType.create({
        slug: "roles",
        namespace: "role",
        label: "역할",
        keyPrefix: "role.",
        isCore: true,
        requiredFields: ["name"],
        now: BASE_NOW,
      }),
    ],
  ]);

  const relationTypes = new Map<string, KbRelationType>([
    [
      "owned_by",
      KbRelationType.create({
        key: "owned_by",
        label: "담당함",
        inverseLabel: "담당 대상",
        fromTypes: ["services", "products"],
        toTypes: ["roles"],
        isCore: true,
        now: BASE_NOW,
      }),
    ],
    [
      "authenticates_with",
      KbRelationType.create({
        key: "authenticates_with",
        label: "인증함",
        inverseLabel: "인증됨",
        fromTypes: ["services", "products"],
        toTypes: ["secrets"],
        isCore: true,
        now: BASE_NOW,
      }),
    ],
    [
      "hosted_on",
      KbRelationType.create({
        key: "hosted_on",
        label: "호스팅됨",
        inverseLabel: "호스팅함",
        isCore: true,
        now: BASE_NOW,
      }),
    ],
    [
      "references",
      KbRelationType.create({
        key: "references",
        label: "참조",
        inverseLabel: "피참조",
        isCore: true,
        now: BASE_NOW,
      }),
    ],
  ]);

  const constraints = new Map<string, KbConstraint>([
    [
      "core-secret-no-raw",
      KbConstraint.create({
        id: "core-secret-no-raw",
        code: "secret_no_raw_value",
        label: "보안 키 실물 값 저장 차단",
        targetType: "secrets",
        ruleKind: "no_raw_secret",
        config: { forbiddenFields: ["value", "secretValue", "plainValue", "rawToken", "password"] },
        isLocked: true,
        enabled: true,
        now: BASE_NOW,
      }),
    ],
    [
      "core-service-owned-by",
      KbConstraint.create({
        id: "core-service-owned-by",
        code: "service_requires_owner",
        label: "서비스 담당자(owned_by) 필수 연결",
        targetType: "services",
        ruleKind: "required_relation",
        config: { relationType: "owned_by" },
        isLocked: false,
        enabled: true,
        now: BASE_NOW,
      }),
    ],
    [
      "core-secret-orphan-warn",
      KbConstraint.create({
        id: "core-secret-orphan-warn",
        code: "secret_orphan_warning",
        label: "보안 키 연결(authenticates_with) 권고",
        targetType: "secrets",
        ruleKind: "orphan_warning",
        config: { relationType: "authenticates_with", direction: "incoming" },
        isLocked: false,
        enabled: true,
        now: BASE_NOW,
      }),
    ],
  ]);

  const outgoingEdges = new Map<string, Array<{ toEntityId: string; relationType: string; sourceField: string }>>();
  let lastSearchParams: Record<string, unknown> | null = null;

  const repo: OntologyRepository = {
    findByKey: async (entityKey) =>
      [...nodes.values()].find((n) => n.entityKey === entityKey && n.deletedAt === null) ?? null,
    findById: async (id) => {
      const node = nodes.get(id);
      return node && node.deletedAt === null ? node : null;
    },
    findIdMapByKeys: async (keys) => {
      const map = new Map<string, string>();
      for (const n of nodes.values()) {
        if (n.deletedAt === null && keys.includes(n.entityKey)) {
          map.set(n.entityKey, n.id);
        }
      }
      return map;
    },
    save: async (node) => {
      nodes.set(node.id, node);
    },
    replaceOutgoingRelations: async (fromEntityId, relations) => {
      outgoingEdges.set(fromEntityId, [...relations]);
    },
    appendRevision: async (rev) => {
      revisions.push(rev);
    },
    findRevision: async (entityId, revisionNo) => {
      const matched = revisions.find(
        (r) => r.entityId === entityId && r.revisionNo === revisionNo,
      );
      if (!matched) return null;
      return {
        revisionNo: matched.revisionNo,
        statusSnapshot: matched.statusSnapshot,
        attributesSnapshot: structuredClone(matched.attributesSnapshot as Record<string, unknown>),
      };
    },
  };

  const schemaRepo: KbSchemaRepository = {
    listEntityTypes: async () => [...entityTypes.values()],
    findEntityTypeBySlug: async (slug) => entityTypes.get(slug.toLowerCase()) ?? null,
    saveEntityType: async (et) => {
      entityTypes.set(et.slug, et);
    },
    deleteEntityType: async (slug) => {
      entityTypes.delete(slug.toLowerCase());
    },
    listRelationTypes: async () => [...relationTypes.values()],
    findRelationTypeByKey: async (key) => relationTypes.get(key.toLowerCase()) ?? null,
    saveRelationType: async (rt) => {
      relationTypes.set(rt.key, rt);
    },
    deleteRelationType: async (key) => {
      relationTypes.delete(key.toLowerCase());
    },
    listConstraints: async () => [...constraints.values()],
    findConstraintById: async (id) => constraints.get(id) ?? null,
    findConstraintByCode: async (code) =>
      [...constraints.values()].find((c) => c.code === code.toLowerCase()) ?? null,
    saveConstraint: async (c) => {
      constraints.set(c.id, c);
    },
  };

  const proposalRepo: KbProposalRepository = {
    findById: async (id) => proposals.get(id) ?? null,
    save: async (proposal) => {
      proposals.set(proposal.id, proposal);
    },
  };

  const toDetail = (n: OntologyNode) => ({
    id: n.id,
    entityKey: n.entityKey,
    namespace: n.namespace,
    domainGroup: n.domainGroup,
    title: n.title,
    summary: n.summary,
    status: n.status,
    pinned: n.pinned,
    validFrom: n.validFrom?.toISOString() ?? null,
    validTo: n.validTo?.toISOString() ?? null,
    currentRevisionNo: n.currentRevisionNo,
    sourceChannel: n.sourceChannel,
    createdBy: toActor(n.createdBy),
    updatedBy: toActor(n.updatedBy),
    attributes: structuredClone(n.attributes as Record<string, unknown>),
    outgoingRelations: [],
    incomingRelations: [],
    createdAt: n.createdAt.toISOString(),
    updatedAt: n.updatedAt.toISOString(),
  });

  const toProposalView = (p: KbProposal): KnowledgeProposalView => ({
    id: p.id,
    entityKey: p.entityKey,
    domainGroup: p.domainGroup,
    kind: p.kind,
    status: p.status,
    beforeSnapshot: p.beforeSnapshot ? structuredClone(p.beforeSnapshot as Record<string, unknown>) : null,
    afterPatch: structuredClone(p.afterPatch as Record<string, unknown>),
    reason: p.reason,
    sourceChannel: p.sourceChannel,
    proposedBy: toActor(p.proposedBy),
    reviewedBy: toActor(p.reviewedBy),
    reviewNote: p.reviewNote,
    reviewedAt: p.reviewedAt?.toISOString() ?? null,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  });

  const query: OntologyQuery = {
    search: async (params) => {
      lastSearchParams = params as Record<string, unknown>;
      const asOf = params.asOf ? new Date(params.asOf) : BASE_NOW;
      const items = [...nodes.values()]
        .filter((n) => n.deletedAt === null)
        .filter((n) => {
          if (params.validity === "active") return isEntityValidAt(n.validFrom, n.validTo, asOf);
          if (params.validity === "scheduled") return Boolean(n.validFrom && n.validFrom > asOf);
          if (params.validity === "expired") return Boolean(n.validTo && n.validTo < asOf);
          if (params.validity === "all") return true;
          const okFrom = params.includeScheduled || !n.validFrom || n.validFrom <= asOf;
          const okTo = params.includeExpired || !n.validTo || n.validTo >= asOf;
          return okFrom && okTo;
        })
        .map((n) => ({
          id: n.id,
          entityKey: n.entityKey,
          namespace: n.namespace,
          domainGroup: n.domainGroup,
          title: n.title,
          summary: n.summary,
          status: n.status,
          pinned: n.pinned,
          validFrom: n.validFrom?.toISOString() ?? null,
          validTo: n.validTo?.toISOString() ?? null,
          currentRevisionNo: n.currentRevisionNo,
          sourceChannel: n.sourceChannel,
          createdBy: toActor(n.createdBy),
          updatedBy: toActor(n.updatedBy),
          updatedAt: n.updatedAt.toISOString(),
        }));
      return { items, nextCursor: null };
    },
    findDetailByKey: async (entityKey) => {
      const node = [...nodes.values()].find((n) => n.entityKey === entityKey && n.deletedAt === null);
      return node ? toDetail(node) : null;
    },
    findSummariesByKeys: async () => new Map(),
    listRevisions: async (entityId) =>
      revisions
        .filter((r) => r.entityId === entityId)
        .sort((a, b) => b.revisionNo - a.revisionNo)
        .map((r) => ({
          id: r.id,
          revisionNo: r.revisionNo,
          changeType: r.changeType,
          statusSnapshot: r.statusSnapshot,
          attributesSnapshot: structuredClone(r.attributesSnapshot as Record<string, unknown>),
          diffSummary: r.diffSummary,
          reason: r.reason,
          actorId: r.actorId,
          actor: toActor(r.actorId),
          approvedBy: r.approvedBy,
          approver: toActor(r.approvedBy),
          approvedAt: r.approvedAt?.toISOString() ?? null,
          sourceChannel: r.sourceChannel ?? "web",
          createdAt: r.createdAt.toISOString(),
        })),
    listGlobalRevisions: async () => [],
    findImpactNodes: async () => [],
    getStats: async () => ({
      total: nodes.size,
      pinned: [...nodes.values()].filter((n) => n.pinned).length,
      byStatus: { verified: 0, inferred: 0, "needs-review": 0 },
      byValidity: { active: 0, scheduled: 0, expired: 0 },
      byNamespace: {},
    }),
    listAllByNamespace: async () => [],
    listPinnedValid: async (asOf, limit) => {
      const matched = [...nodes.values()].filter(
        (n) =>
          n.deletedAt === null &&
          n.pinned &&
          n.status !== "needs-review" &&
          isEntityValidAt(n.validFrom, n.validTo, asOf),
      );
      return {
        items: matched.slice(0, limit).map((n) => ({
          entityKey: n.entityKey,
          title: n.title,
          domainGroup: n.domainGroup,
          namespace: n.namespace,
          status: n.status,
          validFrom: n.validFrom?.toISOString() ?? null,
          validTo: n.validTo?.toISOString() ?? null,
          keyRelations: [],
        })),
        totalPinnedCount: matched.length,
      };
    },
    listAllActiveForReview: async () =>
      [...nodes.values()]
        .filter((n) => n.deletedAt === null)
        .map((n) => ({
          entityKey: n.entityKey,
          domainGroup: n.domainGroup,
          title: n.title,
          summary: n.summary,
          status: n.status,
          attributes: structuredClone(n.attributes as Record<string, unknown>),
          validFrom: n.validFrom,
          validTo: n.validTo,
        })),
    listAllActiveRelationDigests: async () => {
      const digests = [];
      for (const [fromId, edges] of outgoingEdges.entries()) {
        const fromNode = nodes.get(fromId);
        if (!fromNode || fromNode.deletedAt !== null) continue;
        for (const edge of edges) {
          const toNode = nodes.get(edge.toEntityId);
          if (!toNode || toNode.deletedAt !== null) continue;
          digests.push({
            fromEntityKey: fromNode.entityKey,
            toEntityKey: toNode.entityKey,
            relationType: edge.relationType,
          });
        }
      }
      return digests;
    },
    getSchema: async () => ({
      entityTypes: [...entityTypes.values()].map((t) => ({
        slug: t.slug,
        namespace: t.namespace,
        label: t.label,
        keyPrefix: t.keyPrefix,
        icon: t.icon,
        description: t.description,
        isCore: t.isCore,
        requiredFields: [...t.requiredFields],
        optionalFields: [...t.optionalFields],
        defaultTemplate: structuredClone(t.defaultTemplate as Record<string, unknown>),
        invariantCode: t.invariantCode,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
      })),
      relationTypes: [...relationTypes.values()].map((r) => ({
        key: r.key,
        label: r.label,
        inverseLabel: r.inverseLabel,
        fromTypes: [...r.fromTypes],
        toTypes: [...r.toTypes],
        description: r.description,
        isCore: r.isCore,
        createdAt: r.createdAt.toISOString(),
      })),
      constraints: [...constraints.values()].map((c) => ({
        id: c.id,
        code: c.code,
        label: c.label,
        targetType: c.targetType,
        ruleKind: c.ruleKind,
        config: structuredClone(c.config as Record<string, unknown>),
        isLocked: c.isLocked,
        enabled: c.enabled,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      })),
    }),
    listProposals: async (params) =>
      [...proposals.values()]
        .filter((p) => (!params?.status || p.status === params.status))
        .filter((p) => (!params?.entityKey || p.entityKey === params.entityKey))
        .slice(0, params?.limit ?? 50)
        .map(toProposalView),
    findProposalViewById: async (id) => {
      const p = proposals.get(id);
      return p ? toProposalView(p) : null;
    },
  };

  const tx: TxManager = {
    inReadTx: (fn) => fn(),
    inWriteTx: (fn) => fn(),
    current: () => ({}) as never,
  };

  const clock = new FixedClock(BASE_NOW);
  const service = new OntologyService(
    repo,
    schemaRepo,
    proposalRepo,
    query,
    new ExternalImpactRegistry(),
    tx,
    clock,
  );
  const schemaService = new KbSchemaService(schemaRepo, query, tx, clock);
  const proposalService = new KbProposalService(proposalRepo, repo, schemaRepo, query, tx, clock);
  const controller = new OntologyController(service);
  const schemaController = new KbSchemaController(schemaService);
  const proposalController = new KbProposalController(proposalService);

  return {
    service,
    schemaService,
    proposalService,
    controller,
    schemaController,
    proposalController,
    nodes,
    revisions,
    proposals,
    getLastSearchParams: () => lastSearchParams,
  };
}

describe("지식베이스 경량 시간축 도메인 정책 (ADR-0016 §2.10)", () => {
  it("validFrom/validTo 불변식을 검증하고 기준 시점별 유효/예정/과거를 구분한다", () => {
    expect(() =>
      OntologyNode.create({
        id: "00000000-0000-4000-8000-000000000101",
        entityKey: "policy.invalid-range",
        domainGroup: "policies",
        attributes: { title: "잘못된 기간", rule: "테스트" },
        validFrom: new Date("2026-12-31T00:00:00.000Z"),
        validTo: new Date("2026-12-01T00:00:00.000Z"),
        actorId: null,
        now: BASE_NOW,
      }),
    ).toThrow(DomainRuleViolation);

    expect(classifyValidity(null, new Date("2026-12-28T00:00:00.000Z"), BASE_NOW)).toBe("expired");
    expect(classifyValidity(new Date("2027-01-01T00:00:00.000Z"), null, BASE_NOW)).toBe("scheduled");
    expect(
      classifyValidity(
        new Date("2026-12-01T00:00:00.000Z"),
        new Date("2026-12-31T00:00:00.000Z"),
        BASE_NOW,
      ),
    ).toBe("active");
  });

  it("교체(supersede) 시간창 계산 시 겹침 없이 기존 validTo를 마감한다", () => {
    const effective = new Date("2027-01-01T00:00:00.000Z");
    const win = computeSupersedeWindow(new Date("2026-01-01T00:00:00.000Z"), effective);
    expect(win.oldValidTo.toISOString()).toBe("2026-12-31T23:59:59.999Z");
    expect(win.newValidFrom.toISOString()).toBe("2027-01-01T00:00:00.000Z");

    expect(() =>
      computeSupersedeWindow(new Date("2027-02-01T00:00:00.000Z"), effective),
    ).toThrow(DomainRuleViolation);
  });

  it("주간 점검 후보 탐지기가 중복·상충·만료 임박 항목을 구분한다", () => {
    const report = detectKnowledgeReviewCandidates(
      [
        {
          entityKey: "policy.dup-a",
          domainGroup: "policies",
          title: "배포 승인",
          summary: "",
          status: "verified",
          attributes: { title: "배포 승인", rule: "PR 1인 승인" },
          validFrom: null,
          validTo: null,
        },
        {
          entityKey: "policy.dup-b",
          domainGroup: "policies",
          title: "배포  승인",
          summary: "",
          status: "verified",
          attributes: { rule: "PR 1인 승인", title: "배포 승인" },
          validFrom: null,
          validTo: null,
        },
        {
          entityKey: "infra.domain.api-old",
          domainGroup: "domains",
          title: "API 도메인",
          summary: "",
          status: "verified",
          attributes: { domain: "api-old.example.org", provider: "Cloudflare" },
          validFrom: null,
          validTo: new Date("2027-01-03T00:00:00.000Z"),
        },
        {
          entityKey: "infra.domain.api-new",
          domainGroup: "domains",
          title: "API 도메인",
          summary: "",
          status: "verified",
          attributes: { domain: "api-new.example.org", provider: "Cloudflare" },
          validFrom: null,
          validTo: null,
        },
      ],
      BASE_NOW,
      14,
    );

    expect(report.duplicates).toHaveLength(1);
    expect(report.duplicates[0]?.entityKeys).toEqual(["policy.dup-a", "policy.dup-b"]);
    expect(report.conflicts).toHaveLength(1);
    expect(report.conflicts[0]?.entityKeys).toEqual(["infra.domain.api-new", "infra.domain.api-old"]);
    expect(report.expiringSoon).toHaveLength(1);
    expect(report.expiringSoon[0]?.entityKeys).toEqual(["infra.domain.api-old"]);
  });

  it("핵심 요약 목차 마크다운은 [TBox] 2줄 헤더와 항목·관계를 간결히 포맷한다", () => {
    const md = buildPinnedSummaryMarkdown(
      [
        {
          entityKey: "product.fellow",
          title: "Fellow",
          domainGroup: "products",
          namespace: "product",
          status: "verified",
          validFrom: null,
          validTo: null,
          keyRelations: ["hosting_dns: infra.domain.fellow"],
        },
      ],
      BASE_NOW,
      3,
      {
        entityTypes: [{ slug: "products", keyPrefix: "product.", label: "제품" }],
        relationTypes: [{ key: "owned_by" }],
      },
    );
    expect(md).toContain("상위 1/3건");
    expect(md).toContain("[TBox] 유형: products(product.)");
    expect(md).toContain("[TBox] 관계: owned_by");
    expect(md).toContain("`product.fellow` [제품] Fellow → hosting_dns: infra.domain.fellow");
    expect(buildPinnedSummaryMarkdown([], BASE_NOW, 0)).toBe("");
  });
});

describe("지식베이스 원본 비파괴 변경 제안 · TBox 규칙 · 점검 고도화 (ADR-0024)", () => {
  it("directApply=false 제안은 기존 verified 원본을 덮어쓰거나 강등하지 않고 kb_proposals에 저장한다", async () => {
    const { service, proposalService, revisions } = createInMemoryHarness();
    await service.createEntity(
      {
        entityKey: "policy.branch",
        domainGroup: "policies",
        status: "verified",
        pinned: true,
        sourceChannel: "web",
        attributes: { title: "브랜치 규칙", rule: "main 직접 푸시 금지" },
      },
      "writer-1",
    );

    const proposed = await service.proposeChange({
      entityKey: "policy.branch",
      attributesPatch: { rule: "PR 후 머지" },
      reason: "대화 자동 감지",
      actorId: "agent-1",
      sourceChannel: "assistant",
    });

    expect(proposed.status).toBe("verified");
    expect(proposed.revisionNo).toBe(1);
    expect(proposed.proposalStatus).toBe("pending");
    expect(proposed.proposalId).toBeTruthy();

    // 원본이 덮어씌워지거나 강등되지 않고 pinned 요약에도 그대로 남는다.
    const untouched = await service.getDetailByKey("policy.branch");
    expect(untouched.status).toBe("verified");
    expect(untouched.attributes.rule).toBe("main 직접 푸시 금지");
    const pinned = await service.getPinnedSummary();
    expect(pinned.items.map((i) => i.entityKey)).toEqual(["policy.branch"]);

    // 승인(apply) 시에만 원본에 반영되고 이력에 승인자·출처가 기록된다.
    const approved = await proposalService.approveProposal(proposed.proposalId!, {
      mode: "apply",
      reviewNote: "확인 완료",
      actorId: "writer-1",
    });
    expect(approved.proposal.status).toBe("approved");
    expect(approved.entity.attributes.rule).toBe("PR 후 머지");
    expect(approved.entity.sourceChannel).toBe("assistant");
    expect(revisions[revisions.length - 1]?.approvedBy).toBe("writer-1");
    expect(revisions[revisions.length - 1]?.sourceChannel).toBe("assistant");

    // 직접 반영(directApply=true) 및 롤백도 계속 동작한다.
    const direct = await service.proposeChange({
      entityKey: "policy.branch",
      attributesPatch: { rule: "PR 1인 승인 후 머지" },
      title: "브랜치 운영 규칙",
      summary: "PR 1인 승인 기준",
      reason: "편집 권한자 직접 지시",
      actorId: "writer-1",
      directApply: true,
    });
    expect(direct.status).toBe("verified");
    const rolledBack = await service.rollbackEntity(
      "policy.branch",
      { revisionNo: 1, reason: "원복 테스트" },
      "writer-1",
    );
    expect(rolledBack.attributes.rule).toBe("main 직접 푸시 금지");
  });

  it("부분 패치 제안을 supersede 모드로 승인할 때 기존 필수·선택 속성을 보존하며 병합한다", async () => {
    const { service, proposalService } = createInMemoryHarness();
    await service.createEntity(
      {
        entityKey: "infra.domain.old-host",
        domainGroup: "domains",
        status: "verified",
        pinned: true,
        attributes: {
          domain: "old.example.org",
          provider: "Cloudflare",
          note: "보존되어야 할 설명",
        },
      },
      "writer-1",
    );

    const proposed = await service.proposeChange({
      entityKey: "infra.domain.old-host",
      attributesPatch: { domain: "new.example.org" },
      reason: "도메인 이전",
      actorId: "agent-1",
      sourceChannel: "mcp",
    });

    const approved = await proposalService.approveProposal(proposed.proposalId!, {
      mode: "supersede",
      reviewNote: "무중단 교체 승인",
      actorId: "writer-1",
    });
    expect(approved.mode).toBe("supersede");
    expect(approved.entity.attributes.domain).toBe("new.example.org");
    expect(approved.entity.attributes.provider).toBe("Cloudflare");
    expect(approved.entity.attributes.note).toBe("보존되어야 할 설명");
    expect(approved.entity.sourceChannel).toBe("mcp");
  });

  it("네임스페이스와 키 접두어가 불일치하는 유형 생성과 커스텀 보안 불변식 유형의 실물 키 제안을 차단한다", async () => {
    const { schemaService, proposalService } = createInMemoryHarness();
    await expect(
      schemaService.createEntityType({
        slug: "clusters",
        namespace: "infra",
        label: "클러스터",
        keyPrefix: "cluster.",
      }),
    ).rejects.toThrow(DomainRuleViolation);

    await schemaService.createEntityType({
      slug: "vault_keys",
      namespace: "vault",
      label: "볼트 키",
      keyPrefix: "vault.",
      invariantCode: "secret_no_raw_value",
    });
    await expect(
      proposalService.createProposal({
        entityKey: "vault.api-key",
        domainGroup: "vault_keys",
        kind: "create",
        afterPatch: { password: "should-be-blocked-by-invariant" },
        reason: "보안 테스트",
        actorId: "user-1",
      }),
    ).rejects.toThrow(DomainRuleViolation);
  });

  it("잠금 코어 규칙(secret_no_raw_value)은 비활성화할 수 없고 코어 유형은 삭제할 수 없다", async () => {
    const { schemaService } = createInMemoryHarness();
    await expect(
      schemaService.updateConstraint("core-secret-no-raw", { enabled: false }),
    ).rejects.toThrow(DomainRuleViolation);
    await expect(schemaService.deleteEntityType("secrets")).rejects.toThrow(DomainRuleViolation);
    await expect(schemaService.deleteRelationType("owned_by")).rejects.toThrow(DomainRuleViolation);

    const toggled = await schemaService.updateConstraint("core-service-owned-by", { enabled: false });
    expect(toggled.enabled).toBe(false);
  });

  it("점검(review-candidates)에 필수 관계 누락과 고아 보안 키 위반이 포함되고 totalCount에 합산된다", async () => {
    const { service } = createInMemoryHarness();
    await service.createEntity(
      {
        entityKey: "service.billing",
        domainGroup: "services",
        status: "verified",
        attributes: { name: "결제 서비스" },
      },
      "writer-1",
    );
    await service.createEntity(
      {
        entityKey: "secret.unused-key",
        domainGroup: "secrets",
        status: "verified",
        attributes: { env: "UNUSED_KEY", stored_in: ["1Password"] },
      },
      "writer-1",
    );

    const report = await service.getReviewCandidates();
    expect(report.constraintViolations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "missing_required_relation",
          entityKeys: ["service.billing"],
        }),
        expect.objectContaining({
          kind: "orphan_secret",
          entityKeys: ["secret.unused-key"],
        }),
      ]),
    );
    expect(report.totalCount).toBe(
      report.duplicates.length +
        report.conflicts.length +
        report.expiringSoon.length +
        report.constraintViolations.length,
    );
  });

  it("교체(supersede) 시 기존 항목이 만료 처리되어 기본 조회에서 숨겨지고 신규 항목이 핵심 목차에 오른다", async () => {
    const { service } = createInMemoryHarness();
    await service.createEntity(
      {
        entityKey: "infra.domain.api-v1",
        domainGroup: "domains",
        status: "verified",
        pinned: true,
        attributes: { domain: "api-v1.example.org", provider: "Cloudflare" },
        validFrom: "2026-01-01",
      },
      "writer-1",
    );

    const res = await service.supersedeEntity({
      oldEntityKey: "infra.domain.api-v1",
      newEntityKey: "infra.domain.api-v2",
      attributes: { domain: "api-v2.example.org", provider: "Cloudflare" },
      effectiveFrom: "2026-12-29T00:00:00.000Z",
      actorId: "writer-1",
      directApply: true,
    });

    expect(res.supersededValidTo).toBe("2026-12-28T23:59:59.999Z");
    expect((await service.search({})).items.map((i) => i.entityKey)).toEqual(["infra.domain.api-v2"]);
    expect((await service.search({ validity: "expired" })).items.map((i) => i.entityKey)).toEqual([
      "infra.domain.api-v1",
    ]);
    expect((await service.getPinnedSummary()).items.map((i) => i.entityKey)).toEqual([
      "infra.domain.api-v2",
    ]);
  });

  it("기본 검색은 서버 Clock 기준 asOf를 자동 주입하고 미승인 초안은 핵심 요약에서 제외한다", async () => {
    const { service, getLastSearchParams } = createInMemoryHarness();
    await service.createEntity(
      {
        entityKey: "policy.draft-pinned",
        domainGroup: "policies",
        status: "needs-review",
        pinned: true,
        attributes: { title: "초안 정책", rule: "검토 필요" },
      },
      "proposer-1",
    );

    await service.search({});
    expect(getLastSearchParams()?.asOf).toBe(BASE_NOW.toISOString());

    const pinned = await service.getPinnedSummary();
    expect(pinned.items).toHaveLength(0);
    expect(pinned.markdown).toContain("[TBox] 유형:");
  });
});

describe("OntologyController · KbSchemaController · KbProposalController 권한 가드", () => {
  it("모든 엔드포인트에 knowledge.read/propose/write 권한과 ontology:* 스코프가 정렬돼 있다", () => {
    const proto = OntologyController.prototype as unknown as Record<string, object>;
    for (const method of [
      "stats",
      "pinnedSummary",
      "reviewCandidates",
      "globalRevisions",
      "list",
      "getOne",
      "revisions",
      "impact",
    ]) {
      expect(Reflect.getMetadata(REQUIRED_PERMISSIONS_KEY, proto[method]!)).toEqual([
        "knowledge.read",
      ]);
      expect(Reflect.getMetadata(REQUIRED_SCOPE_KEY, proto[method]!)).toBe("ontology:read");
    }

    for (const method of ["create", "update"]) {
      expect(Reflect.getMetadata(REQUIRED_PERMISSIONS_KEY, proto[method]!)).toEqual([
        "knowledge.propose",
      ]);
      expect(Reflect.getMetadata(REQUIRED_SCOPE_KEY, proto[method]!)).toBe("ontology:write");
    }

    for (const method of ["approve", "supersede", "rollback", "remove"]) {
      expect(Reflect.getMetadata(REQUIRED_PERMISSIONS_KEY, proto[method]!)).toEqual([
        "knowledge.write",
      ]);
      expect(Reflect.getMetadata(REQUIRED_SCOPE_KEY, proto[method]!)).toBe("ontology:write");
    }

    const schemaProto = KbSchemaController.prototype as unknown as Record<string, object>;
    expect(Reflect.getMetadata(REQUIRED_PERMISSIONS_KEY, schemaProto.getSchema!)).toEqual([
      "knowledge.read",
    ]);
    for (const method of [
      "createEntityType",
      "updateEntityType",
      "deleteEntityType",
      "createRelationType",
      "deleteRelationType",
      "createConstraint",
      "updateConstraint",
    ]) {
      expect(Reflect.getMetadata(REQUIRED_PERMISSIONS_KEY, schemaProto[method]!)).toEqual([
        "knowledge.write",
      ]);
    }

    const propProto = KbProposalController.prototype as unknown as Record<string, object>;
    expect(Reflect.getMetadata(REQUIRED_PERMISSIONS_KEY, propProto.list!)).toEqual([
      "knowledge.read",
    ]);
    expect(Reflect.getMetadata(REQUIRED_PERMISSIONS_KEY, propProto.create!)).toEqual([
      "knowledge.propose",
    ]);
    expect(Reflect.getMetadata(REQUIRED_PERMISSIONS_KEY, propProto.approve!)).toEqual([
      "knowledge.write",
    ]);
    expect(Reflect.getMetadata(REQUIRED_PERMISSIONS_KEY, propProto.reject!)).toEqual([
      "knowledge.write",
    ]);
  });

  it("knowledge.propose 권한자는 verified 생성이 차단되고 초안은 needs-review로 저장된다", async () => {
    const { controller } = createInMemoryHarness();
    const proposer: AuthPrincipal = {
      userId: "user-propose",
      email: "member@example.org",
      displayName: "멤버",
      role: "member",
      permissions: ["knowledge.read", "knowledge.propose"],
      authType: "session",
      scopes: [],
      allowedProjectIds: null,
    };

    expect(() =>
      controller.create(proposer, {
        entityKey: "policy.no-direct",
        domainGroup: "policies",
        status: "verified",
        attributes: { title: "테스트", rule: "차단 확인" },
      }),
    ).toThrow(BusinessException);

    const created = await controller.create(proposer, {
      entityKey: "policy.proposed",
      domainGroup: "policies",
      attributes: { title: "제안 정책", rule: "검토 대기 확인" },
    });
    expect(created.status).toBe("needs-review");
  });

  it("기존 레거시 시드 키는 update 시 keyPrefix 검사를 완화하고 create 시에는 계속 차단한다", () => {
    const accountsTypeMeta = {
      slug: "accounts",
      namespace: "infra",
      keyPrefix: "infra.account.",
      requiredFields: [],
      invariantCode: null,
    };

    expect(() =>
      OntologyNode.create({
        id: "00000000-0000-4000-8000-000000000201",
        entityKey: "infra.github.org",
        domainGroup: "accounts",
        attributes: { org: "haekii-studio" },
        entityTypeMeta: accountsTypeMeta,
        actorId: "user-admin",
        now: BASE_NOW,
      }),
    ).toThrow(DomainRuleViolation);

    const legacy = OntologyNode.reconstitute({
      id: "00000000-0000-4000-8000-000000000202",
      entityKey: "infra.github.org",
      namespace: "infra",
      domainGroup: "accounts",
      title: "GitHub haekii-studio",
      summary: "기존 계정 시드",
      status: "verified",
      attributes: { org: "haekii-studio" },
      searchText: "infra.github.org GitHub haekii-studio",
      currentRevisionNo: 1,
      validFrom: null,
      validTo: null,
      pinned: false,
      sourceChannel: "web",
      createdBy: "user-admin",
      updatedBy: "user-admin",
      createdAt: BASE_NOW,
      updatedAt: BASE_NOW,
      deletedAt: null,
    });

    expect(() =>
      legacy.update({
        attributes: {
          org: "haekii-studio",
          note: "레거시 시드 키 유지 수정",
        },
        entityTypeMeta: accountsTypeMeta,
        actorId: "user-admin",
        now: BASE_NOW,
      }),
    ).not.toThrow();
    expect(legacy.attributes.note).toBe("레거시 시드 키 유지 수정");
  });
});
