import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import { generatePublicId, isPublicId } from "../../../../shared/domain/public-id";
import {
  ALL_PERMISSION_KEYS,
  normalizePermissions,
  type PermissionKey,
} from "./permission-key";

/**
 * 권한 스위치 16종을 묶어 멤버에게 다중 부여하는 Discord식 역할 애그리거트입니다.
 * 시스템 owner 역할은 워크스페이스 잠금 사고를 막기 위해 삭제와 권한 축소를 차단합니다.
 */
export class Role {
  private static readonly SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

  readonly id!: string;
  readonly publicId!: string;
  readonly slug!: string;
  readonly name!: string;
  readonly description!: string;
  readonly position!: number;
  readonly isSystem!: boolean;
  readonly permissions!: readonly PermissionKey[];
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<Role>) {
    Object.assign(this, {
      ...data,
      permissions: Object.freeze([...data.permissions]),
    });
  }

  static create(params: {
    id: string;
    publicId?: string;
    slug: string;
    name: string;
    description?: string;
    position?: number;
    isSystem?: boolean;
    permissions?: ReadonlyArray<string>;
    now: Date;
  }): Role {
    const slug = params.slug.trim().toLowerCase();
    const name = params.name.trim();
    if (!Role.SLUG_REGEX.test(slug) || slug.length < 2 || slug.length > 48) {
      throw new DomainRuleViolation("역할 슬러그는 소문자 영숫자와 하이픈 조합(2~48자)이어야 합니다.", [
        { field: "slug", message: "예: owner, dev, hr-manager" },
      ]);
    }
    if (!name || name.length > 80) {
      throw new DomainRuleViolation("역할 이름은 1~80자여야 합니다.", [
        { field: "name", message: "역할 이름을 입력하세요." },
      ]);
    }
    const publicId = params.publicId ?? generatePublicId();
    if (!isPublicId(publicId)) {
      throw new DomainRuleViolation("공개 식별자(publicId)는 12자리 영숫자여야 합니다.");
    }
    const isSystem = Boolean(params.isSystem);
    const permissions =
      isSystem && slug === "owner"
        ? [...ALL_PERMISSION_KEYS]
        : normalizePermissions(params.permissions ?? []);

    return new Role({
      id: params.id,
      publicId,
      slug,
      name,
      description: (params.description ?? "").trim().slice(0, 300),
      position: Math.max(0, Math.round(params.position ?? 10)),
      isSystem,
      permissions,
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<Role>): Role {
    return new Role({
      ...row,
      permissions: normalizePermissions(row.permissions),
    });
  }

  isOwnerSystemRole(): boolean {
    return this.isSystem && this.slug === "owner";
  }

  hasPermission(key: PermissionKey): boolean {
    if (this.isOwnerSystemRole()) return true;
    return this.permissions.includes(key);
  }

  update(
    patch: {
      name?: string;
      description?: string;
      position?: number;
      permissions?: ReadonlyArray<string>;
    },
    now: Date,
  ): void {
    const nextName = patch.name !== undefined ? patch.name.trim() : this.name;
    if (!nextName || nextName.length > 80) {
      throw new DomainRuleViolation("역할 이름은 1~80자여야 합니다.");
    }

    let nextPermissions: readonly PermissionKey[] = this.permissions;
    if (patch.permissions !== undefined) {
      const normalized = normalizePermissions(patch.permissions);
      if (this.isOwnerSystemRole()) {
        const missing = ALL_PERMISSION_KEYS.some((key) => !normalized.includes(key));
        if (missing) {
          throw new DomainRuleViolation("시스템 오너 역할의 권한은 축소할 수 없습니다.");
        }
        nextPermissions = Object.freeze([...ALL_PERMISSION_KEYS]);
      } else {
        nextPermissions = Object.freeze(normalized);
      }
    }

    this.assign({
      name: nextName,
      description:
        patch.description !== undefined
          ? patch.description.trim().slice(0, 300)
          : this.description,
      position:
        patch.position !== undefined ? Math.max(0, Math.round(patch.position)) : this.position,
      permissions: nextPermissions,
      updatedAt: now,
    });
  }

  softDelete(now: Date): void {
    if (this.isSystem) {
      throw new DomainRuleViolation("기본 시스템 역할은 삭제할 수 없습니다.");
    }
    this.assign({ updatedAt: now, deletedAt: now });
  }

  private assign(patch: Partial<EntityData<Role>>): void {
    Object.assign(this, patch);
  }
}
