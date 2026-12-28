import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../shared/domain/entity-data";
import { CALENDAR_COLOR_TOKENS, type CalendarColorToken } from "./calendar-types";

export class CalendarLayerPref {
  private static readonly MAX_LAYER_KEY_LENGTH = 120;

  readonly userId!: string;
  readonly layerKey!: string;
  readonly visible!: boolean;
  readonly colorToken!: CalendarColorToken | null;
  readonly updatedAt!: Date;

  private constructor(data: EntityData<CalendarLayerPref>) {
    Object.assign(this, data);
  }

  static create(params: {
    userId: string;
    layerKey: string;
    visible: boolean;
    colorToken?: CalendarColorToken | null;
    now: Date;
  }): CalendarLayerPref {
    const layerKey = params.layerKey.trim();
    if (!layerKey || layerKey.length > CalendarLayerPref.MAX_LAYER_KEY_LENGTH) {
      throw new DomainRuleViolation("유효하지 않은 캘린더 레이어 키입니다.", [
        { field: "layerKey", message: "레이어 키를 확인하세요." },
      ]);
    }
    if (params.colorToken && !CALENDAR_COLOR_TOKENS.includes(params.colorToken)) {
      throw new DomainRuleViolation("지원하지 않는 색상 토큰입니다.", [
        { field: "colorToken", message: "허용된 색상 토큰을 선택하세요." },
      ]);
    }

    return new CalendarLayerPref({
      userId: params.userId,
      layerKey,
      visible: params.visible,
      colorToken: params.colorToken ?? null,
      updatedAt: params.now,
    });
  }

  static reconstitute(data: EntityData<CalendarLayerPref>): CalendarLayerPref {
    return new CalendarLayerPref(data);
  }

  update(patch: { visible?: boolean; colorToken?: CalendarColorToken | null }, now: Date): void {
    if (patch.colorToken && !CALENDAR_COLOR_TOKENS.includes(patch.colorToken)) {
      throw new DomainRuleViolation("지원하지 않는 색상 토큰입니다.", [
        { field: "colorToken", message: "허용된 색상 토큰을 선택하세요." },
      ]);
    }
    this.assign({
      visible: patch.visible ?? this.visible,
      colorToken: patch.colorToken !== undefined ? patch.colorToken : this.colorToken,
      updatedAt: now,
    });
  }

  private assign(patch: Partial<EntityData<CalendarLayerPref>>): void {
    Object.assign(this, patch);
  }
}
