import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { LlmProviderType } from "../../assistant.facade";

export class LlmProvider {
  readonly id!: string;
  readonly name!: string;
  readonly providerType!: LlmProviderType;
  readonly baseUrl!: string | null;
  readonly defaultModel!: string;
  readonly apiKeyEncrypted!: string;
  readonly apiKeyHint!: string;
  readonly isDefault!: boolean;
  readonly enabled!: boolean;
  readonly createdBy!: string | null;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<LlmProvider>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    name: string;
    providerType: LlmProviderType;
    baseUrl?: string | null;
    defaultModel: string;
    apiKeyEncrypted: string;
    apiKeyHint: string;
    isDefault?: boolean;
    enabled?: boolean;
    createdBy: string | null;
    now: Date;
  }): LlmProvider {
    const name = params.name.trim();
    const defaultModel = params.defaultModel.trim();
    const baseUrl = LlmProvider.normalizeBaseUrl(params.baseUrl, params.providerType);

    LlmProvider.validate(name, defaultModel, params.apiKeyEncrypted);

    return new LlmProvider({
      id: params.id,
      name,
      providerType: params.providerType,
      baseUrl,
      defaultModel,
      apiKeyEncrypted: params.apiKeyEncrypted,
      apiKeyHint: params.apiKeyHint,
      isDefault: Boolean(params.isDefault),
      enabled: params.enabled ?? true,
      createdBy: params.createdBy,
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<LlmProvider>): LlmProvider {
    return new LlmProvider(row);
  }

  update(params: {
    name?: string;
    baseUrl?: string | null;
    defaultModel?: string;
    apiKeyEncrypted?: string;
    apiKeyHint?: string;
    isDefault?: boolean;
    enabled?: boolean;
    now: Date;
  }): void {
    const nextName = params.name !== undefined ? params.name.trim() : this.name;
    const nextModel =
      params.defaultModel !== undefined ? params.defaultModel.trim() : this.defaultModel;
    const nextBaseUrl =
      params.baseUrl !== undefined
        ? LlmProvider.normalizeBaseUrl(params.baseUrl, this.providerType)
        : this.baseUrl;
    const nextEncrypted = params.apiKeyEncrypted ?? this.apiKeyEncrypted;

    LlmProvider.validate(nextName, nextModel, nextEncrypted);

    this.assign({
      name: nextName,
      baseUrl: nextBaseUrl,
      defaultModel: nextModel,
      apiKeyEncrypted: nextEncrypted,
      apiKeyHint: params.apiKeyHint ?? this.apiKeyHint,
      isDefault: params.isDefault ?? this.isDefault,
      enabled: params.enabled ?? this.enabled,
      updatedAt: params.now,
    });
  }

  setDefault(isDefault: boolean, now: Date): void {
    this.assign({ isDefault, updatedAt: now });
  }

  softDelete(now: Date): void {
    this.assign({ isDefault: false, enabled: false, deletedAt: now, updatedAt: now });
  }

  private assign(patch: Partial<EntityData<LlmProvider>>): void {
    Object.assign(this, patch);
  }

  private static normalizeBaseUrl(
    raw: string | null | undefined,
    providerType: LlmProviderType,
  ): string | null {
    const trimmed = (raw ?? "").trim();
    if (!trimmed) {
      if (providerType === "openai_compatible") {
        throw new DomainRuleViolation(
          "OpenAI 호환 프로바이더는 베이스 URL을 반드시 입력해야 합니다.",
          [{ field: "baseUrl", message: "예: https://openrouter.ai/api/v1 또는 http://host:11434/v1" }],
        );
      }
      return null;
    }
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new DomainRuleViolation("유효한 베이스 URL 형식이 아닙니다.", [
        { field: "baseUrl", message: "http:// 또는 https://로 시작하는 URL을 입력하세요." },
      ]);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new DomainRuleViolation("베이스 URL은 HTTP 또는 HTTPS만 지원합니다.");
    }
    return parsed.toString().replace(/\/+$/, "");
  }

  private static validate(name: string, defaultModel: string, apiKeyEncrypted: string): void {
    if (!name || name.length > 80) {
      throw new DomainRuleViolation("프로바이더 이름은 1~80자여야 합니다.");
    }
    if (!defaultModel || defaultModel.length > 120) {
      throw new DomainRuleViolation("기본 모델 이름은 1~120자여야 합니다.");
    }
    if (!apiKeyEncrypted) {
      throw new DomainRuleViolation("API 키를 입력해야 합니다.");
    }
  }
}
