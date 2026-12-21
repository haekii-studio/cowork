import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { AssistantScope, BotRoutineConfig } from "../../assistant.facade";

export class AssistantProfile {
  private static readonly MAX_NAME_LENGTH = 80;
  private static readonly MAX_DESCRIPTION_LENGTH = 240;
  private static readonly MAX_INSTRUCTIONS_LENGTH = 4000;
  private static readonly MAX_ROUTINES = 12;

  readonly id!: string;
  readonly scope!: AssistantScope;
  readonly ownerUserId!: string;
  readonly name!: string;
  readonly description!: string;
  readonly avatarShape!: string;
  readonly avatarColor!: string;
  readonly avatarUrl!: string | null;
  readonly routines!: ReadonlyArray<BotRoutineConfig>;
  readonly isDefault!: boolean;
  readonly systemInstructions!: string;
  readonly preferredProviderId!: string | null;
  readonly preferredModel!: string | null;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<AssistantProfile>) {
    Object.assign(this, data);
  }

  static createPersonal(params: {
    id: string;
    ownerUserId: string;
    displayName?: string;
    now: Date;
  }): AssistantProfile {
    const baseName = params.displayName?.trim()
      ? `${params.displayName.trim()}의 개인 비서`
      : "Co-op 개인 비서";
    return new AssistantProfile({
      id: params.id,
      scope: "personal",
      ownerUserId: params.ownerUserId,
      name: baseName.slice(0, AssistantProfile.MAX_NAME_LENGTH),
      description: "회사 지식과 내 기억을 바탕으로 업무를 돕는 1:1 개인 비서",
      avatarShape: "cat",
      avatarColor: "emerald",
      avatarUrl: null,
      routines: [],
      isDefault: true,
      systemInstructions: "",
      preferredProviderId: null,
      preferredModel: null,
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static createBot(params: {
    id: string;
    scope: "personal" | "org";
    ownerUserId: string;
    name: string;
    description?: string;
    avatarShape?: string;
    avatarColor?: string;
    avatarUrl?: string | null;
    systemInstructions?: string;
    preferredProviderId?: string | null;
    preferredModel?: string | null;
    routines?: ReadonlyArray<BotRoutineConfig>;
    isDefault?: boolean;
    now: Date;
  }): AssistantProfile {
    const name = params.name.trim();
    const description = (params.description ?? "").trim();
    const systemInstructions = (params.systemInstructions ?? "").trim();
    const preferredModel = params.preferredModel?.trim() || null;

    if (!name || name.length > AssistantProfile.MAX_NAME_LENGTH) {
      throw new DomainRuleViolation(
        `봇 이름은 1~${AssistantProfile.MAX_NAME_LENGTH}자여야 합니다.`,
      );
    }
    if (description.length > AssistantProfile.MAX_DESCRIPTION_LENGTH) {
      throw new DomainRuleViolation(
        `봇 소개는 최대 ${AssistantProfile.MAX_DESCRIPTION_LENGTH}자까지 입력할 수 있습니다.`,
      );
    }
    if (systemInstructions.length > AssistantProfile.MAX_INSTRUCTIONS_LENGTH) {
      throw new DomainRuleViolation(
        `응답 지침은 최대 ${AssistantProfile.MAX_INSTRUCTIONS_LENGTH}자까지 입력할 수 있습니다.`,
      );
    }
    if (preferredModel && preferredModel.length > 120) {
      throw new DomainRuleViolation("선호 모델 이름은 120자 이하여야 합니다.");
    }

    const routines = AssistantProfile.normalizeRoutines(params.routines ?? []);

    return new AssistantProfile({
      id: params.id,
      scope: params.scope,
      ownerUserId: params.ownerUserId,
      name,
      description,
      avatarShape: params.avatarShape?.trim() || (params.scope === "org" ? "shield" : "cat"),
      avatarColor: params.avatarColor?.trim() || (params.scope === "org" ? "cobalt" : "emerald"),
      avatarUrl: params.avatarUrl?.trim() || null,
      routines,
      isDefault: Boolean(params.isDefault),
      systemInstructions,
      preferredProviderId: params.preferredProviderId ?? null,
      preferredModel,
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<AssistantProfile>): AssistantProfile {
    return new AssistantProfile({
      ...row,
      description: row.description ?? "",
      avatarShape: row.avatarShape || "cat",
      avatarColor: row.avatarColor || "emerald",
      avatarUrl: row.avatarUrl ?? null,
      routines: Array.isArray(row.routines) ? row.routines : [],
      isDefault: Boolean(row.isDefault),
      deletedAt: row.deletedAt ?? null,
    });
  }

  canBeReadBy(userId: string): boolean {
    if (this.deletedAt !== null) return false;
    if (this.scope === "org") return true;
    return this.ownerUserId === userId;
  }

  canBeManagedBy(userId: string, role: "owner" | "admin" | "member"): boolean {
    if (this.deletedAt !== null) return false;
    if (this.scope === "org") {
      return role === "owner" || role === "admin";
    }
    return this.ownerUserId === userId;
  }

  update(params: {
    name?: string;
    description?: string;
    avatarShape?: string;
    avatarColor?: string;
    avatarUrl?: string | null;
    routines?: ReadonlyArray<BotRoutineConfig>;
    systemInstructions?: string;
    preferredProviderId?: string | null;
    preferredModel?: string | null;
    now: Date;
  }): void {
    const nextName = params.name !== undefined ? params.name.trim() : this.name;
    const nextDesc =
      params.description !== undefined ? params.description.trim() : this.description;
    const nextInstructions =
      params.systemInstructions !== undefined
        ? params.systemInstructions.trim()
        : this.systemInstructions;
    const nextModel =
      params.preferredModel !== undefined
        ? params.preferredModel?.trim() || null
        : this.preferredModel;

    if (!nextName || nextName.length > AssistantProfile.MAX_NAME_LENGTH) {
      throw new DomainRuleViolation(
        `비서 이름은 1~${AssistantProfile.MAX_NAME_LENGTH}자여야 합니다.`,
      );
    }
    if (nextDesc.length > AssistantProfile.MAX_DESCRIPTION_LENGTH) {
      throw new DomainRuleViolation(
        `봇 소개는 최대 ${AssistantProfile.MAX_DESCRIPTION_LENGTH}자까지 입력할 수 있습니다.`,
      );
    }
    if (nextInstructions.length > AssistantProfile.MAX_INSTRUCTIONS_LENGTH) {
      throw new DomainRuleViolation(
        `개인 지침은 최대 ${AssistantProfile.MAX_INSTRUCTIONS_LENGTH}자까지 입력할 수 있습니다.`,
      );
    }
    if (nextModel && nextModel.length > 120) {
      throw new DomainRuleViolation("선호 모델 이름은 120자 이하여야 합니다.");
    }

    const nextRoutines =
      params.routines !== undefined
        ? AssistantProfile.normalizeRoutines(params.routines)
        : this.routines;

    this.assign({
      name: nextName,
      description: nextDesc,
      avatarShape:
        params.avatarShape !== undefined
          ? params.avatarShape.trim() || this.avatarShape
          : this.avatarShape,
      avatarColor:
        params.avatarColor !== undefined
          ? params.avatarColor.trim() || this.avatarColor
          : this.avatarColor,
      avatarUrl:
        params.avatarUrl !== undefined ? params.avatarUrl?.trim() || null : this.avatarUrl,
      routines: nextRoutines,
      systemInstructions: nextInstructions,
      preferredProviderId:
        params.preferredProviderId !== undefined
          ? params.preferredProviderId
          : this.preferredProviderId,
      preferredModel: nextModel,
      updatedAt: params.now,
    });
  }

  markRoutineRan(routineId: string, now: Date): void {
    const iso = now.toISOString();
    const updated = this.routines.map((r) => (r.id === routineId ? { ...r, lastRunAt: iso } : r));
    this.assign({ routines: updated, updatedAt: now });
  }

  softDelete(now: Date): void {
    if (this.scope === "personal" && this.isDefault) {
      throw new DomainRuleViolation("기본 개인 비서는 삭제할 수 없습니다.");
    }
    this.assign({ deletedAt: now, updatedAt: now });
  }

  private static normalizeRoutines(
    routines: ReadonlyArray<BotRoutineConfig>,
  ): ReadonlyArray<BotRoutineConfig> {
    if (routines.length > AssistantProfile.MAX_ROUTINES) {
      throw new DomainRuleViolation(
        `루틴은 봇당 최대 ${AssistantProfile.MAX_ROUTINES}개까지 등록할 수 있습니다.`,
      );
    }
    return routines.map((r) => ({
      id: r.id.trim(),
      title: r.title.trim().slice(0, 100),
      prompt: r.prompt.trim().slice(0, 2000),
      schedule: r.schedule.trim().slice(0, 80) || "수동 실행",
      postToFeed: Boolean(r.postToFeed),
      enabled: Boolean(r.enabled),
      lastRunAt: r.lastRunAt ?? null,
    }));
  }

  private assign(patch: Partial<EntityData<AssistantProfile>>): void {
    Object.assign(this, patch);
  }
}
