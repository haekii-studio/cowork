import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { KnowledgeConstraintRuleKind } from "../../ontology.facade";

export class KbConstraint {
  private static readonly CODE_REGEX = /^[a-z][a-z0-9_]{1,63}$/;
  private static readonly ALLOWED_RULE_KINDS: ReadonlySet<KnowledgeConstraintRuleKind> = new Set([
    "no_raw_secret",
    "required_relation",
    "required_field",
    "orphan_warning",
    "expiring_soon",
  ]);

  readonly id!: string;
  readonly code!: string;
  readonly label!: string;
  readonly targetType!: string;
  readonly ruleKind!: KnowledgeConstraintRuleKind;
  readonly config!: Readonly<Record<string, unknown>>;
  readonly isLocked!: boolean;
  readonly enabled!: boolean;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;

  private constructor(data: EntityData<KbConstraint>) {
    Object.assign(this, {
      ...data,
      config: Object.freeze(structuredClone(data.config)),
    });
  }

  static create(params: {
    id: string;
    code: string;
    label: string;
    targetType: string;
    ruleKind: KnowledgeConstraintRuleKind;
    config?: Record<string, unknown>;
    isLocked?: boolean;
    enabled?: boolean;
    now: Date;
  }): KbConstraint {
    const code = params.code.trim().toLowerCase();
    const label = params.label.trim();
    const targetType = params.targetType.trim().toLowerCase();

    if (!KbConstraint.CODE_REGEX.test(code)) {
      throw new DomainRuleViolation(`규칙 코드 형식이 올바르지 않습니다: '${code}'`, [
        { field: "code", message: "영문 소문자 snake_case 형식이어야 합니다." },
      ]);
    }
    if (!label) {
      throw new DomainRuleViolation("규칙 설명(label)이 필요합니다.", [
        { field: "label", message: "규칙 표시 이름을 입력하세요." },
      ]);
    }
    if (!targetType) {
      throw new DomainRuleViolation("적용 대상 유형(targetType)이 필요합니다.", [
        { field: "targetType", message: "예: 'services', 'products', '*'" },
      ]);
    }
    if (!KbConstraint.ALLOWED_RULE_KINDS.has(params.ruleKind)) {
      throw new DomainRuleViolation(`지원하지 않는 규칙 유형입니다: '${params.ruleKind}'`);
    }

    const isLocked = params.isLocked ?? false;
    return new KbConstraint({
      id: params.id,
      code,
      label,
      targetType,
      ruleKind: params.ruleKind,
      config: structuredClone(params.config ?? {}),
      isLocked,
      // 잠금 코어 규칙은 생성 시점에도 비활성화할 수 없습니다.
      enabled: isLocked ? true : (params.enabled ?? true),
      createdAt: params.now,
      updatedAt: params.now,
    });
  }

  static reconstitute(data: EntityData<KbConstraint>): KbConstraint {
    return new KbConstraint(data);
  }

  update(params: {
    label?: string;
    config?: Record<string, unknown>;
    enabled?: boolean;
    now: Date;
  }): void {
    if (this.isLocked && params.enabled === false) {
      throw new DomainRuleViolation(`잠금 코어 규칙('${this.code}')은 비활성화할 수 없습니다.`, [
        { field: "enabled", message: "보안 불변식 규칙은 항상 활성 상태로 유지됩니다." },
      ]);
    }
    if (this.isLocked && params.config !== undefined) {
      throw new DomainRuleViolation(`잠금 코어 규칙('${this.code}')의 설정은 변경할 수 없습니다.`, [
        { field: "config", message: "보안 불변식 규칙 설정은 보호됩니다." },
      ]);
    }

    const nextLabel = params.label !== undefined ? params.label.trim() : this.label;
    if (!nextLabel) {
      throw new DomainRuleViolation("규칙 설명(label)은 비워둘 수 없습니다.", [
        { field: "label", message: "규칙 표시 이름을 입력하세요." },
      ]);
    }

    this.assign({
      label: nextLabel,
      config:
        params.config !== undefined
          ? Object.freeze(structuredClone(params.config))
          : this.config,
      enabled: params.enabled ?? this.enabled,
      updatedAt: params.now,
    });
  }

  private assign(patch: Partial<EntityData<KbConstraint>>): void {
    Object.assign(this, patch);
  }
}
