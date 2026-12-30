import {
  estimateMcpToolTokens,
  estimateTextTokens,
} from "../../../../shared/domain/token-estimate";

/**
 * 플러그인 소속 스킬의 선로드 설명 토큰과 원격 MCP 도구 토큰 추정 계산을 일관되게 캡슐화합니다.
 */
export class TokenEstimatePolicy {
  static estimateText(text: string | null | undefined): number {
    return estimateTextTokens(text);
  }

  static estimateSkillDescription(input: {
    slug: string;
    title: string;
    description: string;
  }): number {
    if (
      !input.slug.trim() &&
      !input.title.trim() &&
      !input.description.trim()
    ) {
      return 0;
    }
    return estimateTextTokens(`- ${input.slug} (${input.title}): ${input.description}`);
  }

  static estimateMcpTool(input: {
    name: string;
    description?: string | null;
    inputJsonSchema?: Record<string, unknown> | null;
  }): number {
    return estimateMcpToolTokens(input);
  }

  static estimateMcpToolsTotal(tools: ReadonlyArray<{ tokenEstimate: number }>): number {
    let total = 0;
    for (const tool of tools) {
      if (Number.isFinite(tool.tokenEstimate) && tool.tokenEstimate > 0) {
        total += Math.floor(tool.tokenEstimate);
      }
    }
    return total;
  }
}
