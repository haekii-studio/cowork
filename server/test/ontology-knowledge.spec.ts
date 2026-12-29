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
import { ExternalImpactRegistry } from "../src/modules/ontology/external-impact.registry";

const BASE_NOW = new Date("2026-12-29T00:00:00.000Z");

function createInMemoryHarness() {
  const nodes = new Map<string, OntologyNode>();
  const revisions: RevisionInsertInput[] = [];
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
    replaceOutgoingRelations: async () => undefined,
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
    attributes: structuredClone(n.attributes as Record<string, unknown>),
    outgoingRelations: [],
    incomingRelations: [],
    createdAt: n.createdAt.toISOString(),
    updatedAt: n.updatedAt.toISOString(),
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
          approvedBy: r.approvedBy,
          approvedAt: r.approvedAt?.toISOString() ?? null,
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
  };

  const tx: TxManager = {
    inReadTx: (fn) => fn(),
    inWriteTx: (fn) => fn(),
    current: () => ({}) as never,
  };

  const service = new OntologyService(
    repo,
    query,
    new ExternalImpactRegistry(),
    tx,
    new FixedClock(BASE_NOW),
  );
  const controller = new OntologyController(service);

  return { service, controller, nodes, revisions, getLastSearchParams: () => lastSearchParams };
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

    expect(
      classifyValidity(null, new Date("2026-12-28T00:00:00.000Z"), BASE_NOW),
    ).toBe("expired");
    expect(
      classifyValidity(new Date("2027-01-01T00:00:00.000Z"), null, BASE_NOW),
    ).toBe("scheduled");
    expect(
      classifyValidity(new Date("2026-12-01T00:00:00.000Z"), new Date("2026-12-31T00:00:00.000Z"), BASE_NOW),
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

  it("주간 자동 점검 후보 탐지기가 중복·상충·만료 임박 항목을 구분한다", () => {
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

  it("핵심 요약 목차 마크다운은 항목 수와 핵심 관계를 간결히 포맷한다", () => {
    const md = buildPinnedSummaryMarkdown(
      [
        {
          entityKey: "product.cowork",
          title: "Cowork",
          domainGroup: "products",
          namespace: "product",
          status: "verified",
          validFrom: null,
          validTo: null,
          keyRelations: ["hosting_dns: infra.domain.cowork"],
        },
      ],
      BASE_NOW,
      3,
    );
    expect(md).toContain("상위 1/3건");
    expect(md).toContain("`product.cowork` [제품] Cowork → hosting_dns: infra.domain.cowork");
    expect(buildPinnedSummaryMarkdown([], BASE_NOW, 0)).toBe("");
  });
});

describe("지식베이스 서비스 2트랙 저장 · 교체 · 요약 지도 · 롤백", () => {
  it("자동 제안(needs-review)과 직접 지시(verified) 2트랙을 기록하고 롤백한다", async () => {
    const { service, revisions } = createInMemoryHarness();
    await service.createEntity(
      {
        entityKey: "policy.branch",
        domainGroup: "policies",
        status: "verified",
        pinned: true,
        attributes: { title: "브랜치 규칙", rule: "main 직접 푸시 금지" },
      },
      "writer-1",
    );

    const proposed = await service.proposeChange({
      entityKey: "policy.branch",
      attributesPatch: { rule: "PR 후 머지" },
      reason: "대화 자동 감지",
      actorId: "agent-1",
    });
    expect(proposed.status).toBe("needs-review");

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
    expect(revisions[revisions.length - 1]?.approvedBy).toBe("writer-1");
    expect((await service.getDetailByKey("policy.branch")).title).toBe("브랜치 운영 규칙");
    expect((await service.getDetailByKey("policy.branch")).summary).toBe("PR 1인 승인 기준");

    const rolledBack = await service.rollbackEntity(
      "policy.branch",
      { revisionNo: 1, reason: "원복 테스트" },
      "writer-1",
    );
    expect(rolledBack.attributes.rule).toBe("main 직접 푸시 금지");
    expect(rolledBack.currentRevisionNo).toBe(4);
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

    const active = await service.search({});
    expect(active.items.map((i) => i.entityKey)).toEqual(["infra.domain.api-v2"]);

    const expired = await service.search({ validity: "expired" });
    expect(expired.items.map((i) => i.entityKey)).toEqual(["infra.domain.api-v1"]);

    const pinned = await service.getPinnedSummary();
    expect(pinned.items.map((i) => i.entityKey)).toEqual(["infra.domain.api-v2"]);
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
    expect(pinned.markdown).toBe("");
  });
});

describe("OntologyController ADR-0011 권한 가드 및 MCP 스코프 호환", () => {
  it("모든 엔드포인트에 knowledge.read/propose/write 권한과 ontology:* 스코프가 정렬돼 있다", () => {
    const proto = OntologyController.prototype as unknown as Record<string, object>;
    const readMethods = [
      "stats",
      "pinnedSummary",
      "reviewCandidates",
      "globalRevisions",
      "list",
      "getOne",
      "revisions",
      "impact",
    ];
    for (const method of readMethods) {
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

    for (const method of ["approve", "supersede", "rollback", "remove", "importYaml"]) {
      expect(Reflect.getMetadata(REQUIRED_PERMISSIONS_KEY, proto[method]!)).toEqual([
        "knowledge.write",
      ]);
      expect(Reflect.getMetadata(REQUIRED_SCOPE_KEY, proto[method]!)).toBe("ontology:write");
    }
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

    const writer: AuthPrincipal = {
      ...proposer,
      userId: "user-writer",
      permissions: ["knowledge.read", "knowledge.propose", "knowledge.write"],
    };
    const verified = await controller.create(writer, {
      entityKey: "policy.direct",
      domainGroup: "policies",
      attributes: { title: "직접 정책", rule: "즉시 반영 확인" },
    });
    expect(verified.status).toBe("verified");
  });
});
