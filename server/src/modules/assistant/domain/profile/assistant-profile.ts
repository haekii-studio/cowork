import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { AssistantScope } from "../../assistant.facade";

export class AssistantProfile {
  private static readonly MAX_NAME_LENGTH = 80;
  private static readonly MAX_INSTRUCTIONS_LENGTH = 4000;

  readonly id!: string;
  readonly scope!: AssistantScope;
  readonly ownerUserId!: string;
  readonly name!: string;
  readonly systemInstructions!: string;
  readonly preferredProviderId!: string | null;
  readonly preferredModel!: string | null;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;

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
      : "Den 개인 비서";
    return new AssistantProfile({
      id: params.id,
      scope: "personal",
      ownerUserId: params.ownerUserId,
      name: baseName.slice(0, AssistantProfile.MAX_NAME_LENGTH),
      systemInstructions: "",
      preferredProviderId: null,
      preferredModel: null,
      createdAt: params.now,
      updatedAt: params.now,
    });
  }

  static reconstitute(row: EntityData<AssistantProfile>): AssistantProfile {
    return new AssistantProfile(row);
  }

  update(params: {
    name?: string;
    systemInstructions?: string;
    preferredProviderId?: string | null;
    preferredModel?: string | null;
    now: Date;
  }): void {
    const nextName = params.name !== undefined ? params.name.trim() : this.name;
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
    if (nextInstructions.length > AssistantProfile.MAX_INSTRUCTIONS_LENGTH) {
      throw new DomainRuleViolation(
        `개인 지침은 최대 ${AssistantProfile.MAX_INSTRUCTIONS_LENGTH}자까지 입력할 수 있습니다.`,
      );
    }
    if (nextModel && nextModel.length > 120) {
      throw new DomainRuleViolation("선호 모델 이름은 120자 이하여야 합니다.");
    }

    this.assign({
      name: nextName,
      systemInstructions: nextInstructions,
      preferredProviderId:
        params.preferredProviderId !== undefined
          ? params.preferredProviderId
          : this.preferredProviderId,
      preferredModel: nextModel,
      updatedAt: params.now,
    });
  }

  private assign(patch: Partial<EntityData<AssistantProfile>>): void {
    Object.assign(this, patch);
  }
}
