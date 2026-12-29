import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import { generatePublicId, isPublicId } from "../../../../shared/domain/public-id";
import type {
  AgentCoreConnections,
  AgentEngine,
  AgentInvokeScope,
  AgentThinkingLevel,
  AssistantScope,
  BotRoutineConfig,
} from "../../assistant.facade";
import { SystemAgentsPolicy } from "./system-agents.policy";

export class AssistantProfile {
  private static readonly MAX_NAME_LENGTH = 80;
  private static readonly MAX_DESCRIPTION_LENGTH = 240;
  private static readonly MAX_INSTRUCTIONS_LENGTH = 4000;
  private static readonly MAX_ROUTINES = 12;

  readonly id!: string;
  readonly publicId!: string;
  readonly scope!: AssistantScope;
  readonly ownerUserId!: string;
  readonly name!: string;
  readonly description!: string;
  readonly avatarShape!: string;
  readonly avatarColor!: string;
  readonly avatarStyle!: "3d" | "2d" | "pixel";
  readonly avatarUrl!: string | null;
  readonly avatarDominantColor!: string | null;
  readonly handle!: string | null;
  readonly engine!: AgentEngine;
  readonly acpEndpoint!: string;
  readonly thinkingLevel!: AgentThinkingLevel;
  readonly invokeScope!: AgentInvokeScope;
  readonly coreConnections!: AgentCoreConnections;
  readonly disabledEquipmentKeys!: ReadonlyArray<string>;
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
    publicId?: string;
    ownerUserId: string;
    displayName?: string;
    now: Date;
  }): AssistantProfile {
    return new AssistantProfile({
      id: params.id,
      publicId: AssistantProfile.resolvePublicId(params.publicId),
      scope: "personal",
      ownerUserId: params.ownerUserId,
      name: "Cowork 에이전트",
      description: "워크스페이스 지식과 대화 맥락을 바탕으로 업무를 돕는 기본 에이전트",
      avatarShape: "cat",
      avatarColor: "emerald",
      avatarStyle: "3d",
      avatarUrl: null,
      avatarDominantColor: null,
      handle: "@cowork-agent",
      engine: "builtin",
      acpEndpoint: "",
      thinkingLevel: "보통",
      invokeScope: "전체",
      coreConnections: { knowledge: true, feed: true, memory: true },
      disabledEquipmentKeys: [],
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
    publicId?: string;
    scope: "personal" | "org";
    ownerUserId: string;
    name: string;
    description?: string;
    avatarShape?: string;
    avatarColor?: string;
    avatarStyle?: "3d" | "2d" | "pixel";
    avatarUrl?: string | null;
    avatarDominantColor?: string | null;
    handle?: string | null;
    engine?: AgentEngine;
    acpEndpoint?: string;
    thinkingLevel?: AgentThinkingLevel;
    invokeScope?: AgentInvokeScope;
    coreConnections?: Partial<AgentCoreConnections>;
    disabledEquipmentKeys?: ReadonlyArray<string>;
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
        `에이전트 이름은 1~${AssistantProfile.MAX_NAME_LENGTH}자여야 합니다.`,
      );
    }
    if (description.length > AssistantProfile.MAX_DESCRIPTION_LENGTH) {
      throw new DomainRuleViolation(
        `에이전트 소개는 최대 ${AssistantProfile.MAX_DESCRIPTION_LENGTH}자까지 입력할 수 있습니다.`,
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
      publicId: AssistantProfile.resolvePublicId(params.publicId),
      scope: params.scope,
      ownerUserId: params.ownerUserId,
      name,
      description,
      avatarShape: params.avatarShape?.trim() || (params.scope === "org" ? "asterisk" : "plus"),
      avatarColor: params.avatarColor?.trim() || (params.scope === "org" ? "#7C5CE7" : "#0D9488"),
      avatarStyle: params.avatarStyle === "2d" ? "2d" : params.avatarStyle === "pixel" ? "pixel" : "3d",
      avatarUrl: params.avatarUrl?.trim() || null,
      avatarDominantColor: params.avatarDominantColor?.trim().toLowerCase() || null,
      handle: AssistantProfile.normalizeHandle(params.handle),
      engine: params.engine ?? "builtin",
      acpEndpoint: (params.acpEndpoint ?? "").trim().slice(0, 512),
      thinkingLevel: params.thinkingLevel ?? "보통",
      invokeScope: params.invokeScope ?? "전체",
      coreConnections: {
        knowledge: params.coreConnections?.knowledge ?? true,
        feed: params.coreConnections?.feed ?? true,
        memory: params.coreConnections?.memory ?? true,
      },
      disabledEquipmentKeys: AssistantProfile.normalizeDisabledKeys(params.disabledEquipmentKeys),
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
      avatarStyle: row.avatarStyle === "2d" ? "2d" : row.avatarStyle === "pixel" ? "pixel" : "3d",
      avatarUrl: row.avatarUrl ?? null,
      avatarDominantColor: row.avatarDominantColor ?? null,
      handle: row.handle ?? null,
      engine: row.engine ?? "builtin",
      acpEndpoint: row.acpEndpoint ?? "",
      thinkingLevel: row.thinkingLevel ?? "보통",
      invokeScope: row.invokeScope ?? "전체",
      coreConnections: {
        knowledge: row.coreConnections?.knowledge ?? true,
        feed: row.coreConnections?.feed ?? true,
        memory: row.coreConnections?.memory ?? true,
      },
      disabledEquipmentKeys: Array.isArray(row.disabledEquipmentKeys)
        ? [...row.disabledEquipmentKeys]
        : [],
      routines: Array.isArray(row.routines) ? row.routines : [],
      isDefault: Boolean(row.isDefault),
      deletedAt: row.deletedAt ?? null,
    });
  }

  isSystemAgent(): boolean {
    return (
      this.scope === "org" &&
      this.isDefault &&
      (SystemAgentsPolicy.isSystemAgentId(this.id) ||
        SystemAgentsPolicy.isSystemAgentHandle(this.handle))
    );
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
    avatarStyle?: "3d" | "2d" | "pixel";
    avatarUrl?: string | null;
    avatarDominantColor?: string | null;
    handle?: string | null;
    engine?: AgentEngine;
    acpEndpoint?: string;
    thinkingLevel?: AgentThinkingLevel;
    invokeScope?: AgentInvokeScope;
    coreConnections?: Partial<AgentCoreConnections>;
    disabledEquipmentKeys?: ReadonlyArray<string>;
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
        `에이전트 이름은 1~${AssistantProfile.MAX_NAME_LENGTH}자여야 합니다.`,
      );
    }
    if (nextDesc.length > AssistantProfile.MAX_DESCRIPTION_LENGTH) {
      throw new DomainRuleViolation(
        `에이전트 소개는 최대 ${AssistantProfile.MAX_DESCRIPTION_LENGTH}자까지 입력할 수 있습니다.`,
      );
    }
    if (nextInstructions.length > AssistantProfile.MAX_INSTRUCTIONS_LENGTH) {
      throw new DomainRuleViolation(
        `응답 지침은 최대 ${AssistantProfile.MAX_INSTRUCTIONS_LENGTH}자까지 입력할 수 있습니다.`,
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
      avatarStyle:
        params.avatarStyle !== undefined
          ? params.avatarStyle === "2d"
            ? "2d"
            : params.avatarStyle === "pixel"
              ? "pixel"
              : "3d"
          : this.avatarStyle,
      avatarUrl:
        params.avatarUrl !== undefined ? params.avatarUrl?.trim() || null : this.avatarUrl,
      avatarDominantColor:
        params.avatarDominantColor !== undefined
          ? params.avatarDominantColor?.trim().toLowerCase() || null
          : this.avatarDominantColor,
      handle:
        params.handle !== undefined
          ? AssistantProfile.normalizeHandle(params.handle)
          : this.handle,
      engine: params.engine ?? this.engine,
      acpEndpoint:
        params.acpEndpoint !== undefined
          ? params.acpEndpoint.trim().slice(0, 512)
          : this.acpEndpoint,
      thinkingLevel: params.thinkingLevel ?? this.thinkingLevel,
      invokeScope: params.invokeScope ?? this.invokeScope,
      coreConnections:
        params.coreConnections !== undefined
          ? {
              knowledge: params.coreConnections.knowledge ?? this.coreConnections.knowledge,
              feed: params.coreConnections.feed ?? this.coreConnections.feed,
              memory: params.coreConnections.memory ?? this.coreConnections.memory,
            }
          : this.coreConnections,
      disabledEquipmentKeys:
        params.disabledEquipmentKeys !== undefined
          ? AssistantProfile.normalizeDisabledKeys(params.disabledEquipmentKeys)
          : this.disabledEquipmentKeys,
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
    if ((this.scope === "personal" && this.isDefault) || this.isSystemAgent()) {
      throw new DomainRuleViolation("기본 에이전트는 삭제할 수 없습니다.");
    }
    this.assign({ deletedAt: now, updatedAt: now });
  }

  private static normalizeRoutines(
    routines: ReadonlyArray<BotRoutineConfig>,
  ): ReadonlyArray<BotRoutineConfig> {
    if (routines.length > AssistantProfile.MAX_ROUTINES) {
      throw new DomainRuleViolation(
        `루틴은 에이전트당 최대 ${AssistantProfile.MAX_ROUTINES}개까지 등록할 수 있습니다.`,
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

  private static normalizeHandle(raw: string | null | undefined): string | null {
    if (!raw) return null;
    const cleaned = raw
      .trim()
      .replace(/^@+/, "")
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return cleaned ? `@${cleaned.slice(0, 48)}` : null;
  }

  private static normalizeDisabledKeys(keys?: ReadonlyArray<string>): string[] {
    if (!keys || keys.length === 0) return [];
    return Array.from(new Set(keys.map((k) => k.trim()).filter(Boolean))).slice(0, 100);
  }

  private static resolvePublicId(candidate?: string): string {
    const value = candidate ?? generatePublicId();
    if (!isPublicId(value)) {
      throw new DomainRuleViolation("공개 식별자(publicId)는 12자리 영숫자여야 합니다.");
    }
    return value;
  }

  private assign(patch: Partial<EntityData<AssistantProfile>>): void {
    Object.assign(this, patch);
  }
}
