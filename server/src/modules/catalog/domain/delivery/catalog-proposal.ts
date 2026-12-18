import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { ContextRevisionFile } from "./context-delivery.policy";

/**
 * 프로젝트 현장에서 개선한 규칙·스킬을 조직 표준으로 승격 심사하기 위한 역기여 제안입니다.
 */
export class CatalogProposal {
  readonly id!: string;
  readonly targetItemId!: string;
  readonly sourceProjectId!: string | null;
  readonly baseVersion!: string;
  readonly proposedContentBody!: string | null;
  readonly proposedFilesJson!: readonly ContextRevisionFile[];
  readonly summary!: string;
  readonly status!: CatalogProposalStatus;
  readonly publishedVersion!: string | null;
  readonly reviewNote!: string | null;
  readonly proposedBy!: string | null;
  readonly reviewedBy!: string | null;
  readonly reviewedAt!: Date | null;
  readonly createdAt!: Date;

  private constructor(data: EntityData<CatalogProposal>) {
    Object.assign(this, {
      ...data,
      proposedFilesJson: Object.freeze(
        data.proposedFilesJson.map((f) => Object.freeze({ ...f })),
      ),
    });
  }

  static create(params: {
    id: string;
    targetItemId: string;
    sourceProjectId: string | null;
    baseVersion: string;
    proposedContentBody: string | null;
    proposedFiles: readonly ContextRevisionFile[];
    summary: string;
    proposedBy: string | null;
    now: Date;
  }): CatalogProposal {
    const summary = params.summary.trim();
    if (summary.length < 3 || summary.length > 500) {
      throw new DomainRuleViolation("개선 제안 요약은 3자 이상 500자 이하로 입력해야 합니다.", [
        { field: "summary", message: "개선 제안 요약을 3자 이상 입력하세요." },
      ]);
    }
    return new CatalogProposal({
      id: params.id,
      targetItemId: params.targetItemId,
      sourceProjectId: params.sourceProjectId,
      baseVersion: params.baseVersion.trim(),
      proposedContentBody: params.proposedContentBody,
      proposedFilesJson: params.proposedFiles,
      summary,
      status: "pending",
      publishedVersion: null,
      reviewNote: null,
      proposedBy: params.proposedBy,
      reviewedBy: null,
      reviewedAt: null,
      createdAt: params.now,
    });
  }

  static reconstitute(row: EntityData<CatalogProposal>): CatalogProposal {
    return new CatalogProposal(row);
  }

  approve(params: {
    publishedVersion: string;
    reviewNote?: string;
    reviewerId: string;
    now: Date;
  }): void {
    if (this.status !== "pending") {
      throw new DomainRuleViolation("대기(pending) 상태인 제안만 승인할 수 있습니다.");
    }
    const version = params.publishedVersion.trim();
    if (!version || version.length > 32) {
      throw new DomainRuleViolation("발행할 새 버전은 1자 이상 32자 이하로 입력해야 합니다.", [
        { field: "newVersion", message: "유효한 버전 문자열을 입력하세요." },
      ]);
    }
    this.assign({
      status: "approved",
      publishedVersion: version,
      reviewNote: params.reviewNote?.trim() || null,
      reviewedBy: params.reviewerId,
      reviewedAt: params.now,
    });
  }

  reject(params: { reviewNote: string; reviewerId: string; now: Date }): void {
    if (this.status !== "pending") {
      throw new DomainRuleViolation("대기(pending) 상태인 제안만 반려할 수 있습니다.");
    }
    const note = params.reviewNote.trim();
    if (note.length < 2 || note.length > 500) {
      throw new DomainRuleViolation("반려 사유는 2자 이상 500자 이하로 입력해야 합니다.", [
        { field: "reviewNote", message: "반려 사유를 2자 이상 입력하세요." },
      ]);
    }
    this.assign({
      status: "rejected",
      reviewNote: note,
      reviewedBy: params.reviewerId,
      reviewedAt: params.now,
    });
  }

  private assign(patch: Partial<EntityData<CatalogProposal>>): void {
    Object.assign(this, patch);
  }
}

export type CatalogProposalStatus = "pending" | "approved" | "rejected";
