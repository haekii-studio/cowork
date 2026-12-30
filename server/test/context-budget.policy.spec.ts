import { describe, expect, it } from "vitest";
import { ContextBudgetPolicy } from "../src/modules/assistant/domain/context-budget.policy";

describe("ContextBudgetPolicy — 2트랙 동적 배율 예산 및 자동 보호 정책 (ADR-0018)", () => {
  it("128K·200K·1M·32K 모델 창 크기별 2트랙 동적 예산과 클램프를 정확히 계산한다", () => {
    expect(ContextBudgetPolicy.computeDynamicBudgets(128_000)).toEqual({
      windowTokens: 128_000,
      track1Budget: 6_400,
      track2Budget: 15_360,
      mcpToolSearchThreshold: 12_800,
    });

    expect(ContextBudgetPolicy.computeDynamicBudgets(200_000)).toEqual({
      windowTokens: 200_000,
      track1Budget: 10_000,
      track2Budget: 24_000,
      mcpToolSearchThreshold: 20_000,
    });

    expect(ContextBudgetPolicy.computeDynamicBudgets(1_000_000)).toEqual({
      windowTokens: 1_000_000,
      track1Budget: 20_000,
      track2Budget: 32_000,
      mcpToolSearchThreshold: 100_000,
    });

    expect(ContextBudgetPolicy.computeDynamicBudgets(32_000)).toEqual({
      windowTokens: 32_000,
      track1Budget: 4_000,
      track2Budget: 8_000,
      mcpToolSearchThreshold: 3_200,
    });
  });

  it("모델 컨텍스트 창 해석은 discovered → catalog → 128K 폴백 순서를 따른다", () => {
    expect(ContextBudgetPolicy.resolveModelContextWindow("custom-model", 256_000)).toEqual({
      tokens: 256_000,
      source: "discovered",
    });
    expect(ContextBudgetPolicy.resolveModelContextWindow("anthropic/claude-sonnet-4-5")).toEqual({
      tokens: 200_000,
      source: "catalog",
    });
    expect(ContextBudgetPolicy.resolveModelContextWindow("gemini-2.5-pro")).toEqual({
      tokens: 1_000_000,
      source: "catalog",
    });
    expect(ContextBudgetPolicy.resolveModelContextWindow("gpt-4.1")).toEqual({
      tokens: 1_000_000,
      source: "catalog",
    });
    expect(ContextBudgetPolicy.resolveModelContextWindow("gpt-4o-mini")).toEqual({
      tokens: 128_000,
      source: "catalog",
    });
    expect(ContextBudgetPolicy.resolveModelContextWindow("unknown-local-model")).toEqual({
      tokens: 128_000,
      source: "fallback",
    });
    expect(ContextBudgetPolicy.formatContextWindowLabel(128_000)).toBe("128K");
    expect(ContextBudgetPolicy.formatContextWindowLabel(200_000)).toBe("200K");
    expect(ContextBudgetPolicy.formatContextWindowLabel(1_048_576)).toBe("1M");
  });

  it("75% 주의 및 100% 초과 경계 상태와 보호 플래그를 정확히 판별한다", () => {
    const ok = ContextBudgetPolicy.evaluateContextBudget({
      windowTokens: 200_000,
      track1Tokens: 1_230,
      skillsTokens: 3_000,
      mcpToolsTokens: 14_900,
      hasRemoteMcp: true,
    });
    expect(ok.track1.status).toBe("ok");
    expect(ok.track1.percent).toBe(12.3);
    expect(ok.track2.percent).toBe(74.6);
    expect(ok.track2.status).toBe("ok");
    expect(ok.mcpToolSearchActive).toBe(false);

    const warn = ContextBudgetPolicy.evaluateContextBudget({
      windowTokens: 200_000,
      track1Tokens: 7_500,
      skillsTokens: 2_000,
      mcpToolsTokens: 16_720,
      hasRemoteMcp: true,
    });
    expect(warn.track1.status).toBe("warning");
    expect(warn.track2.percent).toBe(78);
    expect(warn.track2.status).toBe("warning");
    expect(warn.mcpToolSearchActive).toBe(false);

    const overflowByMcpThreshold = ContextBudgetPolicy.evaluateContextBudget({
      windowTokens: 200_000,
      track1Tokens: 1_000,
      skillsTokens: 500,
      mcpToolsTokens: 20_500,
      hasRemoteMcp: true,
    });
    expect(overflowByMcpThreshold.track2.status).toBe("warning");
    expect(overflowByMcpThreshold.mcpToolSearchActive).toBe(true);
    expect(overflowByMcpThreshold.skillDescriptionTruncationActive).toBe(false);

    const overflowBoth = ContextBudgetPolicy.evaluateContextBudget({
      windowTokens: 200_000,
      track1Tokens: 10_500,
      skillsTokens: 25_000,
      mcpToolsTokens: 1_000,
      hasRemoteMcp: true,
    });
    expect(overflowBoth.track1.status).toBe("overflow");
    expect(overflowBoth.track2.status).toBe("overflow");
    expect(overflowBoth.mcpToolSearchActive).toBe(true);
    expect(overflowBoth.skillDescriptionTruncationActive).toBe(true);
  });

  it("applyOverflowProtection은 MCP 10% 초과 시 Tool Search를 켜고 잔여 초과 시 가장 긴 스킬 설명부터 결정론적으로 축약한다", () => {
    const mcpOnlyTrigger = ContextBudgetPolicy.applyOverflowProtection({
      windowTokens: 128_000,
      skills: [
        {
          canonicalKey: "bundle.dev",
          slug: "code-review",
          title: "코드 리뷰",
          description: "짧은 설명",
        },
      ],
      mcpToolsTotalTokens: 13_000, // > 12,800 (10%)
      hasRemoteMcp: true,
    });
    expect(mcpOnlyTrigger.useMcpToolSearch).toBe(true);
    expect(mcpOnlyTrigger.truncatedCount).toBe(0);

    const longDesc = "가".repeat(600);
    const shortDesc = "간단한 테스트 실행 도우미";
    const skills = Array.from({ length: 45 }, (_, idx) => ({
      canonicalKey: "bundle.dev",
      slug: `skill-${idx}`,
      title: `스킬 ${idx}`,
      description: idx === 0 ? shortDesc : longDesc,
    }));

    const truncated = ContextBudgetPolicy.applyOverflowProtection({
      windowTokens: 128_000,
      skills,
      mcpToolsTotalTokens: 1_000,
      hasRemoteMcp: true,
    });
    expect(truncated.useMcpToolSearch).toBe(true);
    expect(truncated.truncatedCount).toBeGreaterThan(0);
    expect(truncated.skills[0]?.description).toBe(shortDesc);
    expect(truncated.skills[44]?.description.endsWith("…")).toBe(true);
    expect(truncated.skills[44]!.description.length).toBeLessThan(longDesc.length);
  });

  it("isMcpCacheStale은 미동기화·24시간 경과·도구 구성 변경을 정확히 감지한다", () => {
    const baseNow = Date.parse("2026-12-30T12:00:00.000Z");
    const synced23h59m = new Date(baseNow - (24 * 60 - 1) * 60 * 1000).toISOString();
    const synced24h = new Date(baseNow - 24 * 60 * 60 * 1000).toISOString();

    expect(
      ContextBudgetPolicy.isMcpCacheStale({
        toolsSyncedAt: null,
        cachedToolNames: ["a"],
        observedToolNames: ["a"],
        nowMs: baseNow,
      }),
    ).toBe(true);

    expect(
      ContextBudgetPolicy.isMcpCacheStale({
        toolsSyncedAt: synced23h59m,
        cachedToolNames: ["b", "a"],
        observedToolNames: ["a", "b"],
        nowMs: baseNow,
      }),
    ).toBe(false);

    expect(
      ContextBudgetPolicy.isMcpCacheStale({
        toolsSyncedAt: synced24h,
        cachedToolNames: ["a"],
        observedToolNames: ["a"],
        nowMs: baseNow,
      }),
    ).toBe(true);

    expect(
      ContextBudgetPolicy.isMcpCacheStale({
        toolsSyncedAt: synced23h59m,
        cachedToolNames: ["a", "b"],
        observedToolNames: ["a", "c"],
        nowMs: baseNow,
      }),
    ).toBe(true);
  });
});
