/**
 * 모델별 LLM 토큰 사용량 추정 및 API 비용(USD) · 봇 메모리 용량 예산 정책입니다.
 * 단가는 공개 API 기준 추정치(USD / 1M tokens)이며 실제 청구서와 차이가 있을 수 있습니다.
 */
export class UsageCostPolicy {
  static readonly MAX_MEMORY_ITEMS = 50;
  static readonly MAX_MEMORY_CHARS = 24_000;

  private static readonly PRICING_RULES: ReadonlyArray<{
    readonly match: string;
    readonly inputPerMillion: number;
    readonly outputPerMillion: number;
  }> = [
    { match: "opus", inputPerMillion: 15.0, outputPerMillion: 75.0 },
    { match: "claude-sonnet", inputPerMillion: 3.0, outputPerMillion: 15.0 },
    { match: "claude-haiku", inputPerMillion: 0.8, outputPerMillion: 4.0 },
    { match: "gpt-4.1-mini", inputPerMillion: 0.4, outputPerMillion: 1.6 },
    { match: "gpt-4.1-nano", inputPerMillion: 0.1, outputPerMillion: 0.4 },
    { match: "gpt-4.1", inputPerMillion: 2.0, outputPerMillion: 8.0 },
    { match: "gpt-4o-mini", inputPerMillion: 0.15, outputPerMillion: 0.6 },
    { match: "gpt-4o", inputPerMillion: 2.5, outputPerMillion: 10.0 },
    { match: "o4-mini", inputPerMillion: 1.1, outputPerMillion: 4.4 },
    { match: "o3-mini", inputPerMillion: 1.1, outputPerMillion: 4.4 },
    { match: "gemini-3.5-flash-lite", inputPerMillion: 0.075, outputPerMillion: 0.3 },
    { match: "gemini-2.5-flash-lite", inputPerMillion: 0.075, outputPerMillion: 0.3 },
    { match: "flash", inputPerMillion: 0.3, outputPerMillion: 2.5 },
    { match: "gemini-3.1-pro", inputPerMillion: 1.25, outputPerMillion: 10.0 },
    { match: "gemini-2.5-pro", inputPerMillion: 1.25, outputPerMillion: 10.0 },
    { match: "pro", inputPerMillion: 1.25, outputPerMillion: 10.0 },
  ];

  static estimateTokensFromText(text: string): number {
    const trimmed = text.trim();
    if (!trimmed) return 0;
    // 한국어/영문 혼합 텍스트 기준 평균 2.6자당 1토큰으로 보수적 추정
    return Math.max(1, Math.ceil(trimmed.length / 2.6));
  }

  static estimateCostUsd(params: {
    model: string | null | undefined;
    inputTokens: number;
    outputTokens: number;
  }): number {
    const input = Math.max(0, Math.round(params.inputTokens));
    const output = Math.max(0, Math.round(params.outputTokens));
    if (input === 0 && output === 0) return 0;

    const normalized = (params.model ?? "").toLowerCase();
    // 로컬 호환 모델(Ollama/vLLM 등)은 기본 비용 0으로 추정
    if (
      normalized.includes("ollama") ||
      normalized.includes("qwen") ||
      normalized.includes("llama")
    ) {
      return 0;
    }

    const rule = UsageCostPolicy.PRICING_RULES.find((r) => normalized.includes(r.match)) ?? {
      inputPerMillion: 0.5,
      outputPerMillion: 1.5,
    };

    const raw = (input * rule.inputPerMillion + output * rule.outputPerMillion) / 1_000_000;
    return Math.round(raw * 1_000_000) / 1_000_000;
  }
}
