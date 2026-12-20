import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";

export class AppInstallation {
  readonly id!: string;
  readonly catalogItemId!: string;
  readonly scope!: AppInstallScope;
  readonly userId!: string | null;
  readonly pinned!: boolean;
  readonly installedAt!: Date;

  private constructor(data: EntityData<AppInstallation>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    catalogItemId: string;
    scope: AppInstallScope;
    userId: string | null;
    pinned?: boolean;
    now: Date;
  }): AppInstallation {
    if (params.scope === "org" && params.userId !== null) {
      throw new DomainRuleViolation("조직 전체(org) 설치에는 userId를 지정할 수 없습니다.");
    }
    if (params.scope === "personal" && (!params.userId || !params.userId.trim())) {
      throw new DomainRuleViolation("개인(personal) 설치에는 userId가 필수입니다.");
    }

    return new AppInstallation({
      id: params.id,
      catalogItemId: params.catalogItemId,
      scope: params.scope,
      userId: params.scope === "org" ? null : params.userId,
      pinned: Boolean(params.pinned),
      installedAt: params.now,
    });
  }

  static reconstitute(data: EntityData<AppInstallation>): AppInstallation {
    return new AppInstallation(data);
  }

  setPinned(pinned: boolean): void {
    this.assign({ pinned });
  }

  private assign(patch: Partial<EntityData<AppInstallation>>): void {
    Object.assign(this, patch);
  }
}

export type AppInstallScope = "org" | "personal";
