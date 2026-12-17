import type { LlmProvider } from "./llm-provider";

export interface LlmProviderRepository {
  findById(id: string): Promise<LlmProvider | null>;
  findDefaultActive(): Promise<LlmProvider | null>;
  listActive(): Promise<LlmProvider[]>;
  clearDefaultExcept(providerId: string | null, now: Date): Promise<void>;
  save(provider: LlmProvider): Promise<void>;
}

export const LLM_PROVIDER_REPOSITORY = Symbol("LLM_PROVIDER_REPOSITORY");
