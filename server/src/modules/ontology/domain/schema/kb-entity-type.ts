import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";

export class KbEntityType {
  private static readonly SLUG_REGEX = /^[a-z][a-z0-9_-]{1,48}$/;
  private static readonly NAMESPACE_REGEX = /^[a-z][a-z0-9-]{1,32}$/;
  private static readonly KEY_PREFIX_REGEX = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*\.$/;

  readonly slug!: string;
  readonly namespace!: string;
  readonly label!: string;
  readonly keyPrefix!: string;
  readonly icon!: string;
  readonly description!: string;
  readonly isCore!: boolean;
  readonly requiredFields!: ReadonlyArray<string>;
  readonly optionalFields!: ReadonlyArray<string>;
  readonly defaultTemplate!: Readonly<Record<string, unknown>>;
  readonly invariantCode!: string | null;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;

  private constructor(data: EntityData<KbEntityType>) {
    Object.assign(this, {
      ...data,
      requiredFields: Object.freeze([...data.requiredFields]),
      optionalFields: Object.freeze([...data.optionalFields]),
      defaultTemplate: Object.freeze(structuredClone(data.defaultTemplate)),
    });
  }

  static create(params: {
    slug: string;
    namespace: string;
    label: string;
    keyPrefix: string;
    icon?: string;
    description?: string;
    isCore?: boolean;
    requiredFields?: ReadonlyArray<string>;
    optionalFields?: ReadonlyArray<string>;
    defaultTemplate?: Record<string, unknown>;
    invariantCode?: string | null;
    now: Date;
  }): KbEntityType {
    const slug = params.slug.trim().toLowerCase();
    const namespace = params.namespace.trim().toLowerCase();
    const label = params.label.trim();
    const keyPrefix = params.keyPrefix.trim().toLowerCase();

    if (!KbEntityType.SLUG_REGEX.test(slug)) {
      throw new DomainRuleViolation(`유형 슬러그 형식이 올바르지 않습니다: '${slug}'`, [
        { field: "slug", message: "영문 소문자로 시작하고 2~49자의 영문·숫자·-·_만 허용합니다." },
      ]);
    }
    if (!KbEntityType.NAMESPACE_REGEX.test(namespace)) {
      throw new DomainRuleViolation(`네임스페이스 형식이 올바르지 않습니다: '${namespace}'`, [
        { field: "namespace", message: "영문 소문자로 시작하는 2~33자 슬러그여야 합니다." },
      ]);
    }
    if (!label) {
      throw new DomainRuleViolation("유형 표시 이름(label)은 비워둘 수 없습니다.", [
        { field: "label", message: "한글 또는 영문 표시 이름을 입력하세요." },
      ]);
    }
    if (!KbEntityType.KEY_PREFIX_REGEX.test(keyPrefix)) {
      throw new DomainRuleViolation(`키 접두어 형식이 올바르지 않습니다: '${keyPrefix}'`, [
        { field: "keyPrefix", message: "예: 'vendor.' 또는 'infra.host.'처럼 점(.)으로 끝나야 합니다." },
      ]);
    }
    if (!keyPrefix.startsWith(`${namespace}.`)) {
      throw new DomainRuleViolation(
        `키 접두어('${keyPrefix}')는 네임스페이스('${namespace}.')로 시작해야 합니다.`,
        [
          {
            field: "keyPrefix",
            message: `'${namespace}.'로 시작하는 접두어를 지정하세요.`,
          },
        ],
      );
    }

    return new KbEntityType({
      slug,
      namespace,
      label,
      keyPrefix,
      icon: params.icon?.trim() || "solar:document-text-linear",
      description: params.description?.trim() ?? "",
      isCore: params.isCore ?? false,
      requiredFields: KbEntityType.normalizeFields(params.requiredFields ?? []),
      optionalFields: KbEntityType.normalizeFields(params.optionalFields ?? []),
      defaultTemplate: structuredClone(params.defaultTemplate ?? {}),
      invariantCode: params.invariantCode?.trim() || null,
      createdAt: params.now,
      updatedAt: params.now,
    });
  }

  static reconstitute(data: EntityData<KbEntityType>): KbEntityType {
    return new KbEntityType(data);
  }

  update(params: {
    label?: string;
    icon?: string;
    description?: string;
    requiredFields?: ReadonlyArray<string>;
    optionalFields?: ReadonlyArray<string>;
    defaultTemplate?: Record<string, unknown>;
    now: Date;
  }): void {
    const label = params.label !== undefined ? params.label.trim() : this.label;
    if (!label) {
      throw new DomainRuleViolation("유형 표시 이름(label)은 비워둘 수 없습니다.", [
        { field: "label", message: "한글 또는 영문 표시 이름을 입력하세요." },
      ]);
    }
    this.assign({
      label,
      icon: params.icon !== undefined ? params.icon.trim() || this.icon : this.icon,
      description: params.description !== undefined ? params.description.trim() : this.description,
      requiredFields:
        params.requiredFields !== undefined
          ? Object.freeze(KbEntityType.normalizeFields(params.requiredFields))
          : this.requiredFields,
      optionalFields:
        params.optionalFields !== undefined
          ? Object.freeze(KbEntityType.normalizeFields(params.optionalFields))
          : this.optionalFields,
      defaultTemplate:
        params.defaultTemplate !== undefined
          ? Object.freeze(structuredClone(params.defaultTemplate))
          : this.defaultTemplate,
      updatedAt: params.now,
    });
  }

  assertDeletable(): void {
    if (this.isCore) {
      throw new DomainRuleViolation(`코어 유형('${this.slug}')은 삭제할 수 없습니다.`, [
        { field: "slug", message: "시스템 기본 유형은 보호됩니다." },
      ]);
    }
  }

  private static normalizeFields(fields: ReadonlyArray<string>): string[] {
    return [...new Set(fields.map((f) => f.trim()).filter((f) => f.length > 0))];
  }

  private assign(patch: Partial<EntityData<KbEntityType>>): void {
    Object.assign(this, patch);
  }
}
