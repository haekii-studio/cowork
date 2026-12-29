import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import { generatePublicId, isPublicId } from "../../../../shared/domain/public-id";

/**
 * 권한(Role)과 분리된 선택적 조직 소속 단위입니다.
 * 활성 팀이 0개이면 UI에서 숨기며, 1개 이상일 때 조직도와 인앱 결재선 API에 노출합니다.
 */
export class Team {
  private static readonly SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  private static readonly HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

  readonly id!: string;
  readonly publicId!: string;
  readonly slug!: string;
  readonly name!: string;
  readonly description!: string;
  readonly colorHex!: string;
  readonly icon!: string | null;
  readonly parentId!: string | null;
  readonly leadUserId!: string | null;
  readonly position!: number;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<Team>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    publicId?: string;
    slug: string;
    name: string;
    description?: string;
    colorHex?: string;
    icon?: string | null;
    parentId?: string | null;
    leadUserId?: string | null;
    position?: number;
    now: Date;
  }): Team {
    const slug = params.slug.trim().toLowerCase();
    const name = params.name.trim();
    if (!Team.SLUG_REGEX.test(slug) || slug.length < 2 || slug.length > 48) {
      throw new DomainRuleViolation("팀 슬러그는 소문자 영숫자와 하이픈 조합(2~48자)이어야 합니다.", [
        { field: "slug", message: "예: engineering, product, ops" },
      ]);
    }
    if (!name || name.length > 80) {
      throw new DomainRuleViolation("팀 이름은 1~80자여야 합니다.", [
        { field: "name", message: "팀 이름을 입력하세요." },
      ]);
    }
    if (params.parentId && params.parentId === params.id) {
      throw new DomainRuleViolation("팀의 상위 팀으로 자기 자신을 지정할 수 없습니다.");
    }
    const publicId = params.publicId ?? generatePublicId();
    if (!isPublicId(publicId)) {
      throw new DomainRuleViolation("공개 식별자(publicId)는 12자리 영숫자여야 합니다.");
    }
    const rawColor = (params.colorHex ?? "#2563EB").trim().toUpperCase();
    const colorHex = Team.HEX_COLOR_REGEX.test(rawColor) ? rawColor : "#2563EB";
    const icon = params.icon?.trim() || null;
    return new Team({
      id: params.id,
      publicId,
      slug,
      name,
      description: (params.description ?? "").trim().slice(0, 300),
      colorHex,
      icon,
      parentId: params.parentId ?? null,
      leadUserId: params.leadUserId ?? null,
      position: Math.max(0, Math.round(params.position ?? 0)),
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<Team>): Team {
    const rawColor = (row.colorHex ?? "#2563EB").trim().toUpperCase();
    return new Team({
      ...row,
      colorHex: Team.HEX_COLOR_REGEX.test(rawColor) ? rawColor : "#2563EB",
      icon: row.icon ?? null,
    });
  }

  update(
    patch: {
      name?: string;
      description?: string;
      colorHex?: string;
      icon?: string | null;
      parentId?: string | null;
      leadUserId?: string | null;
      position?: number;
    },
    now: Date,
  ): void {
    const nextName = patch.name !== undefined ? patch.name.trim() : this.name;
    if (!nextName || nextName.length > 80) {
      throw new DomainRuleViolation("팀 이름은 1~80자여야 합니다.");
    }
    if (patch.parentId === this.id) {
      throw new DomainRuleViolation("팀의 상위 팀으로 자기 자신을 지정할 수 없습니다.");
    }
    let nextColorHex = this.colorHex;
    if (patch.colorHex !== undefined) {
      const normalized = patch.colorHex.trim().toUpperCase();
      if (!Team.HEX_COLOR_REGEX.test(normalized)) {
        throw new DomainRuleViolation("팀 색상은 #RRGGBB 형식이어야 합니다.");
      }
      nextColorHex = normalized;
    }
    this.assign({
      name: nextName,
      description:
        patch.description !== undefined
          ? patch.description.trim().slice(0, 300)
          : this.description,
      colorHex: nextColorHex,
      icon: patch.icon !== undefined ? patch.icon?.trim() || null : this.icon,
      parentId: patch.parentId !== undefined ? patch.parentId : this.parentId,
      leadUserId: patch.leadUserId !== undefined ? patch.leadUserId : this.leadUserId,
      position:
        patch.position !== undefined ? Math.max(0, Math.round(patch.position)) : this.position,
      updatedAt: now,
    });
  }

  softDelete(now: Date): void {
    this.assign({ updatedAt: now, deletedAt: now });
  }

  private assign(patch: Partial<EntityData<Team>>): void {
    Object.assign(this, patch);
  }
}
