import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { UserRole } from "../../identity.facade";

export class User {
  readonly id!: string;
  readonly email!: string;
  readonly displayName!: string;
  readonly passwordHash!: string | null;
  readonly role!: UserRole;
  readonly isActive!: boolean;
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
    passwordHash: string | null;
    role: UserRole;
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
    return new User({
      id: params.id,
      email,
      displayName,
      passwordHash: params.passwordHash,
      role: params.role,
      isActive: true,
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<User>): User {
    return new User(row);
  }

  isAdminOrOwner(): boolean {
    return this.role === "owner" || this.role === "admin";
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
