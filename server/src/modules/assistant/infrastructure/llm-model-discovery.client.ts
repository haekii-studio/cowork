import net from "node:net";
import { Injectable } from "@nestjs/common";
import type { LlmProviderType } from "../assistant.facade";

/**
 * 연결된 AI 프로바이더의 실제 사용 가능 모델 목록을 API로 조회하는 어댑터입니다.
 * API 키는 요청 헤더로만 전송하며 URL·오류 메시지에 절대 포함하지 않습니다.
 */
@Injectable()
export class LlmModelDiscoveryClient {
  private static readonly REQUEST_TIMEOUT_MS = 8_000;
  private static readonly CACHE_TTL_MS = 5 * 60 * 1000;
  private static readonly BLOCKED_METADATA_HOSTS = new Set([
    "169.254.169.254",
    "169.254.170.2",
    "fd00:ec2::254",
  ]);
  private static readonly NON_CHAT_OPENAI_PATTERN =
    /(embedding|whisper|tts-|dall-e|omni-moderation|babbage|davinci|moderation|sora|audio-preview|realtime)/i;
  private static readonly NON_CHAT_GOOGLE_PATTERN = /(embedding|aqa|imagen|veo|tts)/i;

  private readonly cache = new Map<string, { models: DiscoveredLlmModel[]; cachedAtMs: number }>();

  getCached(providerId: string, nowMs: number): DiscoveredLlmModel[] | null {
    const entry = this.cache.get(providerId);
    if (!entry) return null;
    if (nowMs - entry.cachedAtMs > LlmModelDiscoveryClient.CACHE_TTL_MS) {
      this.cache.delete(providerId);
      return null;
    }
    return entry.models;
  }

  setCached(providerId: string, models: DiscoveredLlmModel[], nowMs: number): void {
    this.cache.set(providerId, { models, cachedAtMs: nowMs });
  }

  invalidate(providerId?: string): void {
    if (!providerId) {
      this.cache.clear();
      return;
    }
    this.cache.delete(providerId);
  }

  findCachedContextWindow(providerId: string, modelId: string, nowMs: number): number | null {
    const models = this.getCached(providerId, nowMs);
    if (!models) return null;
    const target = modelId.trim().toLowerCase();
    const matched = models.find((m) => m.id.toLowerCase() === target);
    const limit = matched?.contextWindowTokens;
    return typeof limit === "number" && Number.isFinite(limit) && limit > 0
      ? Math.round(limit)
      : null;
  }

  async discoverModels(params: {
    providerType: LlmProviderType;
    apiKey: string;
    baseUrl?: string | null;
    fetchFn?: typeof fetch;
  }): Promise<DiscoveredLlmModel[]> {
    const apiKey = params.apiKey.trim();
    if (!apiKey) {
      throw new Error("모델 목록을 조회하려면 API 키가 필요합니다.");
    }
    const fetcher = params.fetchFn ?? fetch;
    const baseUrl = params.baseUrl?.trim() ? LlmModelDiscoveryClient.validateBaseUrl(params.baseUrl) : null;

    if (params.providerType === "google") {
      return this.fetchGoogleModels(baseUrl ?? "https://generativelanguage.googleapis.com/v1beta", apiKey, fetcher);
    }
    if (params.providerType === "anthropic") {
      return this.fetchAnthropicModels(baseUrl ?? "https://api.anthropic.com/v1", apiKey, fetcher);
    }
    if (params.providerType === "openai") {
      return this.fetchOpenAiCompatibleModels(
        baseUrl ?? "https://api.openai.com/v1",
        apiKey,
        fetcher,
        true,
      );
    }
    if (!baseUrl) {
      throw new Error("OpenAI 호환 프로바이더는 API 주소(baseUrl)가 필요합니다.");
    }
    return this.fetchOpenAiCompatibleModels(baseUrl, apiKey, fetcher, false);
  }

  private async fetchGoogleModels(
    baseUrl: string,
    apiKey: string,
    fetcher: typeof fetch,
  ): Promise<DiscoveredLlmModel[]> {
    const endpoint = `${baseUrl.replace(/\/+$/, "").replace(/\/models$/i, "")}/models?pageSize=100`;
    const res = await fetcher(endpoint, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "x-goog-api-key": apiKey,
      },
      signal: AbortSignal.timeout(LlmModelDiscoveryClient.REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(LlmModelDiscoveryClient.formatHttpError("Google Gemini", res.status));
    }
    const json = (await res.json()) as {
      models?: Array<{
        name?: string;
        displayName?: string;
        supportedGenerationMethods?: string[];
        inputTokenLimit?: number;
      }>;
    };
    const items = Array.isArray(json.models) ? json.models : [];
    const discovered: DiscoveredLlmModel[] = [];
    const seen = new Set<string>();
    for (const item of items) {
      const rawName = typeof item.name === "string" ? item.name.trim() : "";
      if (!rawName) continue;
      const id = rawName.replace(/^models\//i, "");
      if (!id || seen.has(id)) continue;
      const methods = Array.isArray(item.supportedGenerationMethods)
        ? item.supportedGenerationMethods
        : [];
      if (methods.length > 0 && !methods.includes("generateContent")) continue;
      if (LlmModelDiscoveryClient.NON_CHAT_GOOGLE_PATTERN.test(id)) continue;
      seen.add(id);
      const display = typeof item.displayName === "string" ? item.displayName.trim() : "";
      const contextWindowTokens = LlmModelDiscoveryClient.extractPositiveInt(item.inputTokenLimit);
      discovered.push({
        id,
        label: display && display !== id ? `${display} (${id})` : id,
        ownedBy: "google",
        ...(contextWindowTokens !== null ? { contextWindowTokens } : {}),
      });
    }
    return discovered.sort((a, b) => LlmModelDiscoveryClient.compareGoogleModelOrder(a.id, b.id));
  }

  private async fetchAnthropicModels(
    baseUrl: string,
    apiKey: string,
    fetcher: typeof fetch,
  ): Promise<DiscoveredLlmModel[]> {
    const cleanBase = baseUrl.replace(/\/+$/, "").replace(/\/models$/i, "");
    const endpoint = cleanBase.endsWith("/v1")
      ? `${cleanBase}/models?limit=100`
      : `${cleanBase}/v1/models?limit=100`;
    const res = await fetcher(endpoint, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      signal: AbortSignal.timeout(LlmModelDiscoveryClient.REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(LlmModelDiscoveryClient.formatHttpError("Anthropic", res.status));
    }
    const json = (await res.json()) as {
      data?: Array<{
        id?: string;
        display_name?: string;
        max_input_tokens?: number;
        context_window?: number;
        context_length?: number;
      }>;
    };
    const items = Array.isArray(json.data) ? json.data : [];
    const seen = new Set<string>();
    const discovered: DiscoveredLlmModel[] = [];
    for (const item of items) {
      const id = typeof item.id === "string" ? item.id.trim() : "";
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const display = typeof item.display_name === "string" ? item.display_name.trim() : "";
      const contextWindowTokens = LlmModelDiscoveryClient.extractPositiveInt(
        item.max_input_tokens ?? item.context_window ?? item.context_length,
      );
      discovered.push({
        id,
        label: display && display !== id ? `${display} (${id})` : id,
        ownedBy: "anthropic",
        ...(contextWindowTokens !== null ? { contextWindowTokens } : {}),
      });
    }
    return discovered.sort((a, b) => b.id.localeCompare(a.id));
  }

  private async fetchOpenAiCompatibleModels(
    baseUrl: string,
    apiKey: string,
    fetcher: typeof fetch,
    filterNonChat: boolean,
  ): Promise<DiscoveredLlmModel[]> {
    const cleanBase = baseUrl.replace(/\/+$/, "").replace(/\/models$/i, "");
    const endpoint = `${cleanBase}/models`;
    const res = await fetcher(endpoint, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(LlmModelDiscoveryClient.REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      const label = filterNonChat ? "OpenAI" : "OpenAI 호환 API";
      throw new Error(LlmModelDiscoveryClient.formatHttpError(label, res.status));
    }
    const json = (await res.json()) as {
      data?: Array<{
        id?: string;
        name?: string;
        owned_by?: string;
        context_length?: number;
        context_window?: number;
        max_input_tokens?: number;
      }>;
    };
    const items = Array.isArray(json.data) ? json.data : [];
    const seen = new Set<string>();
    const discovered: DiscoveredLlmModel[] = [];
    for (const item of items) {
      const id = typeof item.id === "string" ? item.id.trim() : "";
      if (!id || seen.has(id)) continue;
      if (filterNonChat && LlmModelDiscoveryClient.NON_CHAT_OPENAI_PATTERN.test(id)) continue;
      seen.add(id);
      const display = typeof item.name === "string" ? item.name.trim() : "";
      const contextWindowTokens = LlmModelDiscoveryClient.extractPositiveInt(
        item.context_length ?? item.context_window ?? item.max_input_tokens,
      );
      discovered.push({
        id,
        label: display && display !== id ? `${display} (${id})` : id,
        ownedBy: typeof item.owned_by === "string" ? item.owned_by : null,
        ...(contextWindowTokens !== null ? { contextWindowTokens } : {}),
      });
    }
    return discovered.sort((a, b) => a.id.localeCompare(b.id));
  }

  static validateBaseUrl(rawUrl: string): string {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl.trim());
    } catch {
      throw new Error("올바른 http 또는 https API 주소가 아닙니다.");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("API 주소는 http 또는 https 프로토콜만 지원합니다.");
    }
    if (parsed.username || parsed.password) {
      throw new Error("인증 정보가 포함된 API 주소는 허용되지 않습니다.");
    }
    const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (LlmModelDiscoveryClient.BLOCKED_METADATA_HOSTS.has(hostname)) {
      throw new Error("클라우드 메타데이터 주소는 허용되지 않습니다.");
    }
    if (net.isIP(hostname) === 4 && hostname.startsWith("169.254.")) {
      throw new Error("링크-로컬 메타데이터 주소는 허용되지 않습니다.");
    }
    return parsed.toString().replace(/\/+$/, "");
  }

  private static compareGoogleModelOrder(a: string, b: string): number {
    const rank = (id: string) => {
      if (id.startsWith("gemini-3")) return 0;
      if (id.startsWith("gemini-2.5")) return 1;
      if (id.startsWith("gemini-2")) return 2;
      if (id.startsWith("gemini-")) return 3;
      return 4;
    };
    const rDiff = rank(a) - rank(b);
    if (rDiff !== 0) return rDiff;
    return b.localeCompare(a);
  }

  private static extractPositiveInt(raw: unknown): number | null {
    return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.round(raw) : null;
  }

  private static formatHttpError(providerLabel: string, status: number): string {
    if (status === 401 || status === 403) {
      return `${providerLabel} API 키 인증에 실패했어요 (HTTP ${status}). 키와 권한을 확인해 주세요.`;
    }
    if (status === 404) {
      return `${providerLabel} 모델 목록 엔드포인트를 찾지 못했어요 (HTTP 404). API 주소를 확인하거나 모델 ID를 직접 입력해 주세요.`;
    }
    return `${providerLabel} 모델 목록 조회에 실패했어요 (HTTP ${status}).`;
  }
}

export interface DiscoveredLlmModel {
  id: string;
  label: string;
  ownedBy?: string | null;
  contextWindowTokens?: number | null;
}
