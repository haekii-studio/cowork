import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { UserRole } from "../../identity.facade";

export class User {
  readonly id!: string;
  readonly email!: string;
  readonly displayName!: string;
  readonly title!: string;
  readonly passwordHash!: string | null;
  readonly role!: UserRole;
  readonly isActive!: boolean;
  readonly monthlyTokenLimit!: number | null;
  readonly quotaEnforceHardBlock!: boolean;
  readonly quotaWarn80Month!: string | null;
  readonly quotaWarn100Month!: string | null;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<User>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    email: string;
    displayName: string;
    title?: string;
    passwordHash: string | null;
    role: UserRole;
    monthlyTokenLimit?: number | null;
    quotaEnforceHardBlock?: boolean;
    now: Date;
  }): User {
    const email = params.email.trim().toLowerCase();
    const displayName = params.displayName.trim();
    if (!email || !email.includes("@")) {
      throw new DomainRuleViolation("올바른 이메일 주소가 아닙니다.", [
        { field: "email", message: "유효한 이메일 형식을 입력하세요." },
      ]);
    }
    if (!displayName) {
      throw new DomainRuleViolation("표시 이름은 비어 있을 수 없습니다.", [
        { field: "displayName", message: "표시 이름을 입력하세요." },
      ]);
    }
    const normalizedLimit =
      params.monthlyTokenLimit !== undefined && params.monthlyTokenLimit !== null
        ? Math.max(0, Math.round(params.monthlyTokenLimit))
        : null;
    return new User({
      id: params.id,
      email,
      displayName,
      title: (params.title ?? "").trim().slice(0, 80),
      passwordHash: params.passwordHash,
      role: params.role,
      isActive: true,
      monthlyTokenLimit: normalizedLimit && normalizedLimit > 0 ? normalizedLimit : null,
      quotaEnforceHardBlock: Boolean(params.quotaEnforceHardBlock),
      quotaWarn80Month: null,
      quotaWarn100Month: null,
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<User>): User {
    return new User({
      ...row,
      title: row.title ?? "",
      monthlyTokenLimit: row.monthlyTokenLimit ?? null,
      quotaEnforceHardBlock: Boolean(row.quotaEnforceHardBlock),
      quotaWarn80Month: row.quotaWarn80Month ?? null,
      quotaWarn100Month: row.quotaWarn100Month ?? null,
    });
  }

  isAdminOrOwner(): boolean {
    return this.role === "owner" || this.role === "admin";
  }

  updateProfile(
    patch: {
      displayName?: string;
      title?: string;
      monthlyTokenLimit?: number | null;
      quotaEnforceHardBlock?: boolean;
    },
    now: Date,
  ): void {
    const nextName = patch.displayName !== undefined ? patch.displayName.trim() : this.displayName;
    if (!nextName || nextName.length > 80) {
      throw new DomainRuleViolation("표시 이름은 1~80자여야 합니다.");
    }
    const nextTitle = patch.title !== undefined ? patch.title.trim().slice(0, 80) : this.title;
    let nextLimit = this.monthlyTokenLimit;
    if (patch.monthlyTokenLimit !== undefined) {
      nextLimit =
        patch.monthlyTokenLimit !== null && patch.monthlyTokenLimit > 0
          ? Math.round(patch.monthlyTokenLimit)
          : null;
    }
    this.assign({
      displayName: nextName,
      title: nextTitle,
      monthlyTokenLimit: nextLimit,
      quotaEnforceHardBlock:
        patch.quotaEnforceHardBlock !== undefined
          ? patch.quotaEnforceHardBlock
          : this.quotaEnforceHardBlock,
      updatedAt: now,
    });
  }

  syncPrimaryRole(role: UserRole, now: Date): void {
    if (this.role === role) return;
    this.assign({ role, updatedAt: now });
  }

  markQuotaWarned(threshold: 80 | 100, monthKey: string, now: Date): void {
    if (threshold === 100) {
      this.assign({
        quotaWarn80Month: monthKey,
        quotaWarn100Month: monthKey,
        updatedAt: now,
      });
      return;
    }
    this.assign({ quotaWarn80Month: monthKey, updatedAt: now });
  }

  deactivate(now: Date): void {
    this.assign({ isActive: false, updatedAt: now });
  }

  activate(now: Date): void {
    this.assign({ isActive: true, updatedAt: now });
  }

  setPasswordHash(passwordHash: string, now: Date): void {
    this.assign({ passwordHash, updatedAt: now });
  }

  private assign(patch: Partial<EntityData<User>>): void {
    Object.assign(this, patch);
  }
}
