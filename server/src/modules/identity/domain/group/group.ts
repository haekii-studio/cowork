import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";

export class Group {
  private static readonly SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

  readonly id!: string;
  readonly slug!: string;
  readonly name!: string;
  readonly description!: string;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<Group>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    slug: string;
    name: string;
    description?: string;
    now: Date;
  }): Group {
    const slug = params.slug.trim().toLowerCase();
    const name = params.name.trim();
    if (!Group.SLUG_REGEX.test(slug) || slug.length < 2 || slug.length > 48) {
      throw new DomainRuleViolation("그룹 슬러그는 소문자 영숫자와 하이픈 조합(2~48자)이어야 합니다.", [
        { field: "slug", message: "예: dev, finance, ops" },
      ]);
    }
    if (!name || name.length > 80) {
      throw new DomainRuleViolation("그룹 이름은 1~80자여야 합니다.", [
        { field: "name", message: "그룹 이름을 입력하세요." },
      ]);
    }
    return new Group({
      id: params.id,
      slug,
      name,
      description: (params.description ?? "").trim().slice(0, 300),
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<Group>): Group {
    return new Group(row);
  }

  update(patch: { name?: string; description?: string }, now: Date): void {
    const nextName = patch.name !== undefined ? patch.name.trim() : this.name;
    if (!nextName || nextName.length > 80) {
      throw new DomainRuleViolation("그룹 이름은 1~80자여야 합니다.");
    }
    this.assign({
      name: nextName,
      description:
        patch.description !== undefined
          ? patch.description.trim().slice(0, 300)
          : this.description,
      updatedAt: now,
    });
  }

  softDelete(now: Date): void {
    this.assign({ updatedAt: now, deletedAt: now });
  }

  private assign(patch: Partial<EntityData<Group>>): void {
    Object.assign(this, patch);
  }
}
