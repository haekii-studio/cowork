import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";

export class KbRelationType {
  private static readonly KEY_REGEX = /^[a-z][a-z0-9_]{1,63}$/;

  readonly key!: string;
  readonly label!: string;
  readonly inverseLabel!: string;
  readonly fromTypes!: ReadonlyArray<string>;
  readonly toTypes!: ReadonlyArray<string>;
  readonly description!: string;
  readonly isCore!: boolean;
  readonly createdAt!: Date;

  private constructor(data: EntityData<KbRelationType>) {
    Object.assign(this, {
      ...data,
      fromTypes: Object.freeze([...data.fromTypes]),
      toTypes: Object.freeze([...data.toTypes]),
    });
  }

  static create(params: {
    key: string;
    label: string;
    inverseLabel: string;
    fromTypes?: ReadonlyArray<string>;
    toTypes?: ReadonlyArray<string>;
    description?: string;
    isCore?: boolean;
    now: Date;
  }): KbRelationType {
    const key = params.key.trim().toLowerCase();
    const label = params.label.trim();
    const inverseLabel = params.inverseLabel.trim();

    if (!KbRelationType.KEY_REGEX.test(key)) {
      throw new DomainRuleViolation(`관계 키 형식이 올바르지 않습니다: '${key}'`, [
        { field: "key", message: "영문 소문자로 시작하는 snake_case(2~64자) 형식이어야 합니다." },
      ]);
    }
    if (!label || !inverseLabel) {
      throw new DomainRuleViolation("관계 정방향·역방향 한글 라벨이 모두 필요합니다.", [
        { field: "label", message: "예: '인증함' / '인증됨'" },
      ]);
    }

    return new KbRelationType({
      key,
      label,
      inverseLabel,
      fromTypes: KbRelationType.normalize(params.fromTypes ?? []),
      toTypes: KbRelationType.normalize(params.toTypes ?? []),
      description: params.description?.trim() ?? "",
      isCore: params.isCore ?? false,
      createdAt: params.now,
    });
  }

  static reconstitute(data: EntityData<KbRelationType>): KbRelationType {
    return new KbRelationType(data);
  }

  assertDeletable(): void {
    if (this.isCore) {
      throw new DomainRuleViolation(`코어 관계('${this.key}')는 삭제할 수 없습니다.`, [
        { field: "key", message: "시스템 기본 관계는 보호됩니다." },
      ]);
    }
  }

  private static normalize(list: ReadonlyArray<string>): string[] {
    return [...new Set(list.map((v) => v.trim().toLowerCase()).filter((v) => v.length > 0))];
  }
}
