import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import { generatePublicId, isPublicId } from "../../../../shared/domain/public-id";
import type { UserRole } from "../../identity.facade";

export class User {
  readonly id!: string;
  readonly publicId!: string;
  readonly email!: string;
  readonly displayName!: string;
  readonly title!: string;
  readonly phone!: string;
  readonly birthDate!: string;
  readonly note!: string;
  readonly avatarMember!: string | null;
  readonly avatarStyle!: "3d" | "2d" | "pixel";
  readonly avatarBgColor!: string | null;
  readonly avatarUrl!: string | null;
  readonly avatarDominantColor!: string | null;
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
    publicId?: string;
    email: string;
    displayName: string;
    title?: string;
    phone?: string;
    birthDate?: string;
    note?: string;
    avatarMember?: string | null;
    avatarStyle?: "3d" | "2d" | "pixel";
    avatarBgColor?: string | null;
    avatarUrl?: string | null;
    avatarDominantColor?: string | null;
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
    const publicId = params.publicId ?? generatePublicId();
    if (!isPublicId(publicId)) {
      throw new DomainRuleViolation("공개 식별자(publicId)는 12자리 영숫자여야 합니다.");
    }
    const normalizedLimit =
      params.monthlyTokenLimit !== undefined && params.monthlyTokenLimit !== null
        ? Math.max(0, Math.round(params.monthlyTokenLimit))
        : null;
    return new User({
      id: params.id,
      publicId,
      email,
      displayName,
      title: (params.title ?? "").trim().slice(0, 80),
      phone: (params.phone ?? "").trim().slice(0, 40),
      birthDate: (params.birthDate ?? "").trim().slice(0, 20),
      note: (params.note ?? "").trim().slice(0, 1000),
      avatarMember: params.avatarMember?.trim() || null,
      avatarStyle: params.avatarStyle === "2d" ? "2d" : params.avatarStyle === "pixel" ? "pixel" : "3d",
      avatarBgColor: params.avatarBgColor?.trim().toUpperCase() || null,
      avatarUrl: params.avatarUrl?.trim() || null,
      avatarDominantColor: params.avatarDominantColor?.trim().toLowerCase() || null,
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
      phone: row.phone ?? "",
      birthDate: row.birthDate ?? "",
      note: row.note ?? "",
      avatarMember: row.avatarMember ?? null,
      avatarStyle: row.avatarStyle === "2d" ? "2d" : row.avatarStyle === "pixel" ? "pixel" : "3d",
      avatarBgColor: row.avatarBgColor ?? null,
      avatarUrl: row.avatarUrl ?? null,
      avatarDominantColor: row.avatarDominantColor ?? null,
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
      phone?: string;
      birthDate?: string;
      note?: string;
      avatarMember?: string | null;
      avatarStyle?: "3d" | "2d" | "pixel";
      avatarBgColor?: string | null;
      avatarUrl?: string | null;
      avatarDominantColor?: string | null;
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
    const nextPhone = patch.phone !== undefined ? patch.phone.trim().slice(0, 40) : this.phone;
    const nextBirthDate =
      patch.birthDate !== undefined ? patch.birthDate.trim().slice(0, 20) : this.birthDate;
    const nextNote = patch.note !== undefined ? patch.note.trim().slice(0, 1000) : this.note;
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
      phone: nextPhone,
      birthDate: nextBirthDate,
      note: nextNote,
      avatarMember:
        patch.avatarMember !== undefined ? patch.avatarMember?.trim() || null : this.avatarMember,
      avatarStyle:
        patch.avatarStyle !== undefined ? (patch.avatarStyle === "2d" ? "2d" : patch.avatarStyle === "pixel" ? "pixel" : "3d") : this.avatarStyle,
      avatarBgColor:
        patch.avatarBgColor !== undefined
          ? patch.avatarBgColor?.trim().toUpperCase() || null
          : this.avatarBgColor,
      avatarUrl:
        patch.avatarUrl !== undefined ? patch.avatarUrl?.trim() || null : this.avatarUrl,
      avatarDominantColor:
        patch.avatarDominantColor !== undefined
          ? patch.avatarDominantColor?.trim().toLowerCase() || null
          : this.avatarDominantColor,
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
