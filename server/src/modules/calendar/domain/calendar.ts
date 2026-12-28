import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../shared/domain/entity-data";
import { CALENDAR_COLOR_TOKENS, type CalendarColorToken, type CalendarScopeType } from "./calendar-types";

export class Calendar {
  private static readonly MAX_NAME_LENGTH = 100;
  private static readonly MAX_DESCRIPTION_LENGTH = 500;

  readonly id!: string;
  readonly scopeType!: CalendarScopeType;
  readonly name!: string;
  readonly description!: string;
  readonly colorToken!: CalendarColorToken;
  readonly ownerUserId!: string | null;
  readonly teamId!: string | null;
  readonly sourceAppSlug!: string | null;
  readonly isDefault!: boolean;
  readonly isReadOnly!: boolean;
  readonly createdBy!: string | null;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<Calendar>) {
    Object.assign(this, data);
  }

  static layerKeyFor(calendarId: string): string {
    return `cal:${calendarId}`;
  }

  static create(params: {
    id: string;
    scopeType: CalendarScopeType;
    name: string;
    description?: string;
    colorToken?: CalendarColorToken;
    ownerUserId?: string | null;
    teamId?: string | null;
    sourceAppSlug?: string | null;
    isDefault?: boolean;
    isReadOnly?: boolean;
    createdBy?: string | null;
    now: Date;
  }): Calendar {
    const name = Calendar.normalizeName(params.name);
    const description = Calendar.normalizeDescription(params.description ?? "");
    const colorToken = Calendar.normalizeColorToken(params.colorToken ?? "primary");
    const sourceAppSlug = params.sourceAppSlug ? params.sourceAppSlug.trim().toLowerCase() : null;

    if (params.scopeType === "personal" && !params.ownerUserId) {
      throw new DomainRuleViolation("개인 캘린더는 소유 멤버가 필요합니다.");
    }
    if (params.scopeType === "team" && !params.teamId) {
      throw new DomainRuleViolation("팀 캘린더는 대상 팀이 필요합니다.");
    }
    if (params.scopeType === "external" && !sourceAppSlug) {
      throw new DomainRuleViolation("외부 캘린더는 출처 플러그인 식별자가 필요합니다.");
    }

    // 외부 플러그인 캘린더는 원본이 단일 원본이므로 항상 읽기 전용으로 고정한다.
    const isReadOnly = params.scopeType === "external" ? true : Boolean(params.isReadOnly);

    return new Calendar({
      id: params.id,
      scopeType: params.scopeType,
      name,
      description,
      colorToken,
      ownerUserId: params.scopeType === "personal" ? (params.ownerUserId ?? null) : null,
      teamId: params.scopeType === "team" ? (params.teamId ?? null) : null,
      sourceAppSlug: params.scopeType === "external" ? sourceAppSlug : null,
      isDefault: Boolean(params.isDefault),
      isReadOnly,
      createdBy: params.createdBy ?? null,
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(data: EntityData<Calendar>): Calendar {
    return new Calendar(data);
  }

  update(
    patch: {
      name?: string;
      description?: string;
      colorToken?: CalendarColorToken;
    },
    now: Date,
  ): void {
    const nextName = patch.name !== undefined ? Calendar.normalizeName(patch.name) : this.name;
    const nextDescription =
      patch.description !== undefined
        ? Calendar.normalizeDescription(patch.description)
        : this.description;
    const nextColorToken =
      patch.colorToken !== undefined
        ? Calendar.normalizeColorToken(patch.colorToken)
        : this.colorToken;

    this.assign({
      name: nextName,
      description: nextDescription,
      colorToken: nextColorToken,
      updatedAt: now,
    });
  }

  softDelete(now: Date): void {
    if (this.deletedAt !== null) return;
    if (this.isDefault) {
      throw new DomainRuleViolation("기본 캘린더는 삭제할 수 없습니다.");
    }
    this.assign({
      deletedAt: now,
      updatedAt: now,
    });
  }

  private assign(patch: Partial<EntityData<Calendar>>): void {
    Object.assign(this, patch);
  }

  private static normalizeName(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > Calendar.MAX_NAME_LENGTH) {
      throw new DomainRuleViolation(
        `캘린더 이름은 1자 이상 ${Calendar.MAX_NAME_LENGTH}자 이하이어야 합니다.`,
        [{ field: "name", message: "올바른 캘린더 이름을 입력하세요." }],
      );
    }
    return trimmed;
  }

  private static normalizeDescription(raw: string): string {
    const trimmed = raw.trim();
    if (trimmed.length > Calendar.MAX_DESCRIPTION_LENGTH) {
      throw new DomainRuleViolation(
        `캘린더 설명은 ${Calendar.MAX_DESCRIPTION_LENGTH}자를 초과할 수 없습니다.`,
        [{ field: "description", message: "설명을 줄여 주세요." }],
      );
    }
    return trimmed;
  }

  private static normalizeColorToken(token: CalendarColorToken): CalendarColorToken {
    if (!CALENDAR_COLOR_TOKENS.includes(token)) {
      throw new DomainRuleViolation("지원하지 않는 색상 토큰입니다.", [
        { field: "colorToken", message: "허용된 색상 토큰을 선택하세요." },
      ]);
    }
    return token;
  }
}
