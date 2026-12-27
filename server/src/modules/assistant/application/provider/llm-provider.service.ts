import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { decryptSecret, encryptSecret, maskSecretHint } from "../../../../shared/security/secret-box";
import type { AuthPrincipal } from "../../../identity";
import { LlmProvider } from "../../domain/provider/llm-provider";
import {
  LLM_PROVIDER_REPOSITORY,
  type LlmProviderRepository,
} from "../../domain/provider/llm-provider.repository";
import { LlmModelDiscoveryClient } from "../../infrastructure/llm-model-discovery.client";
import { AssistantErrorCode } from "../assistant.error-code";
import { ASSISTANT_QUERY, type AssistantQuery } from "../assistant.query";
import type { LlmProviderModelsView, LlmProviderView } from "../assistant.views";
import type {
  CreateLlmProviderRequest,
  DiscoverLlmModelsRequest,
  UpdateLlmProviderRequest,
} from "./llm-provider.requests";

@Injectable()
export class LlmProviderService {
  constructor(
    @Inject(LLM_PROVIDER_REPOSITORY) private readonly repo: LlmProviderRepository,
    @Inject(ASSISTANT_QUERY) private readonly query: AssistantQuery,
    @Inject(LlmModelDiscoveryClient) private readonly modelDiscovery: LlmModelDiscoveryClient,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  list(): Promise<LlmProviderView[]> {
    return this.tx.inReadTx(() => this.query.listLlmProviders());
  }

  async create(
    principal: AuthPrincipal,
    body: CreateLlmProviderRequest,
  ): Promise<LlmProviderView> {
    const now = this.clock.now();
    const secret = LlmProviderService.resolveMasterSecret();
    const apiKeyEncrypted = encryptSecret(body.apiKey.trim(), secret);
    const apiKeyHint = maskSecretHint(body.apiKey.trim());

    const existingList = await this.tx.inReadTx(() => this.repo.listActive());
    const shouldBeDefault = body.isDefault ?? existingList.length === 0;

    const provider = LlmProvider.create({
      id: crypto.randomUUID(),
      name: body.name,
      providerType: body.providerType,
      baseUrl: body.baseUrl ?? null,
      defaultModel: body.defaultModel,
      apiKeyEncrypted,
      apiKeyHint,
      isDefault: shouldBeDefault,
      enabled: body.enabled ?? true,
      createdBy: principal.userId,
      now,
    });

    await this.tx.inWriteTx(async () => {
      if (provider.isDefault) {
        await this.repo.clearDefaultExcept(provider.id, now);
      }
      await this.repo.save(provider);
    });

    return LlmProviderService.toView(provider);
  }

  async update(id: string, body: UpdateLlmProviderRequest): Promise<LlmProviderView> {
    const provider = await this.tx.inReadTx(() => this.repo.findById(id));
    if (!provider) {
      throw new BusinessException(AssistantErrorCode.PROVIDER_NOT_FOUND);
    }

    const now = this.clock.now();
    let apiKeyEncrypted: string | undefined;
    let apiKeyHint: string | undefined;
    if (body.apiKey !== undefined) {
      const secret = LlmProviderService.resolveMasterSecret();
      apiKeyEncrypted = encryptSecret(body.apiKey.trim(), secret);
      apiKeyHint = maskSecretHint(body.apiKey.trim());
    }

    provider.update({
      name: body.name,
      baseUrl: body.baseUrl,
      defaultModel: body.defaultModel,
      apiKeyEncrypted,
      apiKeyHint,
      isDefault: body.isDefault,
      enabled: body.enabled,
      now,
    });

    await this.tx.inWriteTx(async () => {
      if (provider.isDefault) {
        await this.repo.clearDefaultExcept(provider.id, now);
      }
      await this.repo.save(provider);
    });

    this.modelDiscovery.invalidate(provider.id);
    return LlmProviderService.toView(provider);
  }

  async remove(id: string): Promise<void> {
    const provider = await this.tx.inReadTx(() => this.repo.findById(id));
    if (!provider) {
      throw new BusinessException(AssistantErrorCode.PROVIDER_NOT_FOUND);
    }
    provider.softDelete(this.clock.now());
    await this.tx.inWriteTx(async () => {
      await this.repo.save(provider);
    });
    this.modelDiscovery.invalidate(provider.id);
  }

  async listModelsForProvider(id: string, forceRefresh = false): Promise<LlmProviderModelsView> {
    const provider = await this.tx.inReadTx(() => this.repo.findById(id));
    if (!provider) {
      throw new BusinessException(AssistantErrorCode.PROVIDER_NOT_FOUND);
    }

    const now = this.clock.now();
    if (!forceRefresh) {
      const cached = this.modelDiscovery.getCached(provider.id, now.getTime());
      if (cached) {
        return {
          providerId: provider.id,
          providerType: provider.providerType,
          models: cached,
          source: "remote",
          errorMessage: null,
          fetchedAt: now.toISOString(),
        };
      }
    }

    // 외부 모델 목록 조회 HTTP 요청은 DB 트랜잭션 바깥에서 수행합니다.
    const apiKey = decryptSecret(provider.apiKeyEncrypted, LlmProviderService.resolveMasterSecret());
    try {
      const models = await this.modelDiscovery.discoverModels({
        providerType: provider.providerType,
        apiKey,
        baseUrl: provider.baseUrl,
      });
      if (models.length > 0) {
        this.modelDiscovery.setCached(provider.id, models, now.getTime());
        return {
          providerId: provider.id,
          providerType: provider.providerType,
          models,
          source: "remote",
          errorMessage: null,
          fetchedAt: now.toISOString(),
        };
      }
      return {
        providerId: provider.id,
        providerType: provider.providerType,
        models: [{ id: provider.defaultModel, label: provider.defaultModel }],
        source: "fallback",
        errorMessage: "조회된 사용 가능 모델이 없어 기본 모델만 표시합니다.",
        fetchedAt: now.toISOString(),
      };
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "모델 목록을 불러오지 못했어요.";
      return {
        providerId: provider.id,
        providerType: provider.providerType,
        models: [{ id: provider.defaultModel, label: provider.defaultModel }],
        source: "fallback",
        errorMessage: message,
        fetchedAt: now.toISOString(),
      };
    }
  }

  async discoverModels(body: DiscoverLlmModelsRequest): Promise<LlmProviderModelsView> {
    const now = this.clock.now();
    try {
      const models = await this.modelDiscovery.discoverModels({
        providerType: body.providerType,
        apiKey: body.apiKey,
        baseUrl: body.baseUrl,
      });
      return {
        providerId: null,
        providerType: body.providerType,
        models,
        source: "remote",
        errorMessage: null,
        fetchedAt: now.toISOString(),
      };
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "API 키 연결 및 모델 조회에 실패했어요.";
      return {
        providerId: null,
        providerType: body.providerType,
        models: [],
        source: "fallback",
        errorMessage: message,
        fetchedAt: now.toISOString(),
      };
    }
  }

  private static resolveMasterSecret(): string {
    const env = getEnv();
    return env.COWORK_SECRET_KEY ?? env.SESSION_SECRET;
  }

  private static toView(provider: LlmProvider): LlmProviderView {
    return {
      id: provider.id,
      name: provider.name,
      providerType: provider.providerType,
      baseUrl: provider.baseUrl,
      defaultModel: provider.defaultModel,
      apiKeyHint: provider.apiKeyHint,
      isDefault: provider.isDefault,
      enabled: provider.enabled,
      createdAt: provider.createdAt.toISOString(),
      updatedAt: provider.updatedAt.toISOString(),
    };
  }
}
