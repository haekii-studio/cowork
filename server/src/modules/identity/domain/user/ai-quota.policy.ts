import type { BillingSource } from "../role/permission-key";

/**
 * 멤버별 월간 AI 토큰 한도 판정 정책입니다.
 * 80%·100% 소프트 경고는 기본 적용되며, 선택적 하드 차단은 회사 공용 키(billing_source='org')에만 적용됩니다.
 */
export class AiQuotaPolicy {
  static formatMonthKey(date: Date): string {
    return date.toISOString().slice(0, 7);
  }

  static getMonthStartUtc(date: Date): Date {
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1, 0, 0, 0, 0));
  }

  static evaluate(params: {
    usedOrgTokens: number;
    monthlyTokenLimit: number | null;
    enforceHardBlock: boolean;
    billingSource: BillingSource;
    lastWarn80Month?: string | null;
    lastWarn100Month?: string | null;
    monthKey?: string;
  }): AiQuotaEvaluation {
    const used = Math.max(0, Math.round(params.usedOrgTokens));
    const limit =
      params.monthlyTokenLimit !== null && params.monthlyTokenLimit > 0
        ? Math.round(params.monthlyTokenLimit)
        : null;

    if (limit === null) {
      return {
        usagePercent: 0,
        status: "ok",
        shouldBlock: false,
        crossedWarningThreshold: null,
      };
    }

    const usagePercent = Math.round((used / limit) * 1000) / 10;
    const isPersonalByok = params.billingSource === "personal";
    const overLimit = used >= limit;
    const overWarn = usagePercent >= 80;

    let status: AiQuotaStatus = "ok";
    if (overLimit && params.enforceHardBlock && !isPersonalByok) {
      status = "blocked";
    } else if (overLimit) {
      status = "warn_100";
    } else if (overWarn) {
      status = "warn_80";
    }

    let crossedWarningThreshold: 80 | 100 | null = null;
    if (params.monthKey) {
      if (overLimit && params.lastWarn100Month !== params.monthKey) {
        crossedWarningThreshold = 100;
      } else if (overWarn && params.lastWarn80Month !== params.monthKey) {
        crossedWarningThreshold = 80;
      }
    }

    return {
      usagePercent,
      status,
      shouldBlock: overLimit && params.enforceHardBlock && !isPersonalByok,
      crossedWarningThreshold,
    };
  }
}

export type AiQuotaStatus = "ok" | "warn_80" | "warn_100" | "blocked";

export interface AiQuotaEvaluation {
  readonly usagePercent: number;
  readonly status: AiQuotaStatus;
  readonly shouldBlock: boolean;
  readonly crossedWarningThreshold: 80 | 100 | null;
}
