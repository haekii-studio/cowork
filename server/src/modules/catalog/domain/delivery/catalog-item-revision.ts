import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import { computeAggregateContentHash, type ContextRevisionFile } from "./context-delivery.policy";

/**
 * 카탈로그 항목의 특정 버전 불변 스냅샷입니다.
 * 프로젝트별 3-way 병합과 변경 Diff 조회의 기준(base)으로 사용됩니다.
 */
export class CatalogItemRevision {
  readonly id!: string;
  readonly catalogItemId!: string;
  readonly version!: string;
  readonly contentHash!: string;
  readonly contentBody!: string | null;
  readonly filesJson!: readonly ContextRevisionFile[];
  readonly changelog!: string;
  readonly createdBy!: string | null;
  readonly createdAt!: Date;

  private constructor(data: EntityData<CatalogItemRevision>) {
    Object.assign(this, {
      ...data,
      filesJson: Object.freeze(data.filesJson.map((f) => Object.freeze({ ...f }))),
    });
  }

  static create(params: {
    id: string;
    catalogItemId: string;
    version: string;
    contentBody: string | null;
    files: readonly ContextRevisionFile[];
    changelog: string;
    createdBy: string | null;
    now: Date;
  }): CatalogItemRevision {
    const version = params.version.trim();
    if (!version || version.length > 32) {
      throw new DomainRuleViolation("버전 문자열은 1자 이상 32자 이하로 입력해야 합니다.", [
        { field: "version", message: "유효한 버전 형식을 입력하세요." },
      ]);
    }
    const contentHash = computeAggregateContentHash(params.contentBody, params.files);
    return new CatalogItemRevision({
      id: params.id,
      catalogItemId: params.catalogItemId,
      version,
      contentHash,
      contentBody: params.contentBody,
      filesJson: params.files,
      changelog: params.changelog.trim().slice(0, 1000),
      createdBy: params.createdBy,
      createdAt: params.now,
    });
  }

  static reconstitute(row: EntityData<CatalogItemRevision>): CatalogItemRevision {
    return new CatalogItemRevision(row);
  }
}
