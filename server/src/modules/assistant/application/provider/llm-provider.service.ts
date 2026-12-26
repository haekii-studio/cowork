import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { BusinessException } from "../../../../shared/error/business-exception";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { encryptSecret, maskSecretHint } from "../../../../shared/security/secret-box";
import type { AuthPrincipal } from "../../../identity";
import { LlmProvider } from "../../domain/provider/llm-provider";
import {
  LLM_PROVIDER_REPOSITORY,
  type LlmProviderRepository,
} from "../../domain/provider/llm-provider.repository";
import { AssistantErrorCode } from "../assistant.error-code";
import { ASSISTANT_QUERY, type AssistantQuery } from "../assistant.query";
import type { LlmProviderView } from "../assistant.views";
import type { CreateLlmProviderRequest, UpdateLlmProviderRequest } from "./llm-provider.requests";

@Injectable()
export class LlmProviderService {
  constructor(
    @Inject(LLM_PROVIDER_REPOSITORY) private readonly repo: LlmProviderRepository,
    @Inject(ASSISTANT_QUERY) private readonly query: AssistantQuery,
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
