import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import { scanSecretsInValue } from "../../../../shared/domain/secret-scanner";
import type {
  KnowledgeProposalKind,
  KnowledgeProposalStatus,
  KnowledgeSourceChannel,
} from "../../ontology.facade";

export class KbProposal {
  private static readonly FORBIDDEN_SECRET_FIELDS = [
    "value",
    "secretValue",
    "plainValue",
    "rawToken",
    "password",
  ];

  readonly id!: string;
  readonly entityKey!: string;
  readonly domainGroup!: string;
  readonly kind!: KnowledgeProposalKind;
  readonly status!: KnowledgeProposalStatus;
  readonly beforeSnapshot!: Readonly<Record<string, unknown>> | null;
  readonly afterPatch!: Readonly<Record<string, unknown>>;
  readonly reason!: string;
  readonly sourceChannel!: KnowledgeSourceChannel;
  readonly proposedBy!: string | null;
  readonly reviewedBy!: string | null;
  readonly reviewNote!: string | null;
  readonly reviewedAt!: Date | null;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;

  private constructor(data: EntityData<KbProposal>) {
    Object.assign(this, {
      ...data,
      beforeSnapshot: data.beforeSnapshot
        ? Object.freeze(structuredClone(data.beforeSnapshot))
        : null,
      afterPatch: Object.freeze(structuredClone(data.afterPatch)),
    });
  }

  static create(params: {
    id: string;
    entityKey: string;
    domainGroup: string;
    kind: KnowledgeProposalKind;
    beforeSnapshot: Record<string, unknown> | null;
    afterPatch: Record<string, unknown>;
    reason: string;
    sourceChannel?: KnowledgeSourceChannel;
    enforceNoRawSecret?: boolean;
    proposedBy: string | null;
    now: Date;
  }): KbProposal {
    const entityKey = params.entityKey.trim();
    const domainGroup = params.domainGroup.trim();
    if (!entityKey || !domainGroup) {
      throw new DomainRuleViolation("변경 제안에는 대상 키와 유형이 필요합니다.");
    }

    // 제안 큐 단계에서도 실물 시크릿 유입은 무조건 차단합니다.
    const secretFindings = scanSecretsInValue(params.afterPatch);
    if (secretFindings.length > 0) {
      throw new DomainRuleViolation(
        "변경 제안에 실제 시크릿 값으로 의심되는 문자열이 포함되어 저장을 차단했습니다.",
        secretFindings.map((f) => ({ field: "afterPatch", message: f.message })),
      );
    }

    if (domainGroup === "secrets" || params.enforceNoRawSecret === true) {
      const candidateAttrs =
        params.afterPatch.attributes &&
        typeof params.afterPatch.attributes === "object" &&
        !Array.isArray(params.afterPatch.attributes)
          ? (params.afterPatch.attributes as Record<string, unknown>)
          : params.afterPatch;
      const forbidden = KbProposal.FORBIDDEN_SECRET_FIELDS.filter((field) => field in candidateAttrs);
      if (forbidden.length > 0) {
        throw new DomainRuleViolation(
          "보안 키 변경 제안에 실제 시크릿 값 필드는 포함할 수 없습니다.",
          forbidden.map((field) => ({
            field: `afterPatch.${field}`,
            message: "실제 시크릿 값 필드는 구조적으로 저장할 수 없습니다.",
          })),
        );
      }
    }

    return new KbProposal({
      id: params.id,
      entityKey,
      domainGroup,
      kind: params.kind,
      status: "pending",
      beforeSnapshot: params.beforeSnapshot ? structuredClone(params.beforeSnapshot) : null,
      afterPatch: structuredClone(params.afterPatch),
      reason: params.reason.trim(),
      sourceChannel: params.sourceChannel ?? "web",
      proposedBy: params.proposedBy,
      reviewedBy: null,
      reviewNote: null,
      reviewedAt: null,
      createdAt: params.now,
      updatedAt: params.now,
    });
  }

  static reconstitute(data: EntityData<KbProposal>): KbProposal {
    return new KbProposal(data);
  }

  approve(reviewerId: string, reviewNote: string | null | undefined, now: Date): void {
    this.assertPending();
    this.assign({
      status: "approved",
      reviewedBy: reviewerId,
      reviewNote: reviewNote?.trim() || null,
      reviewedAt: now,
      updatedAt: now,
    });
  }

  reject(reviewerId: string, reviewNote: string | null | undefined, now: Date): void {
    this.assertPending();
    this.assign({
      status: "rejected",
      reviewedBy: reviewerId,
      reviewNote: reviewNote?.trim() || null,
      reviewedAt: now,
      updatedAt: now,
    });
  }

  private assertPending(): void {
    if (this.status !== "pending") {
      throw new DomainRuleViolation("이미 처리된 변경 제안입니다.", [
        { field: "status", message: `현재 상태는 '${this.status}'입니다.` },
      ]);
    }
  }

  private assign(patch: Partial<EntityData<KbProposal>>): void {
    Object.assign(this, patch);
  }
}
