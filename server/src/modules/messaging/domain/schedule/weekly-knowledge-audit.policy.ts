import type { KnowledgeReviewReport } from "../../../ontology";

/**
 * ADR-0016 §2.10 주간 지식베이스 자동 점검 예약 작업의 식별 기준과 제안 보고서 형식을 캡슐화합니다.
 * 자동 삭제는 금지하며 중복·상충·만료 임박 항목의 정리 제안만 생성합니다.
 */
export class WeeklyKnowledgeAuditPolicy {
  static readonly SCHEDULE_TITLE = "주간 지식베이스 점검";
  static readonly DEFAULT_CRON_EXPR = "0 9 * * 1"; // 매주 월요일 오전 9시 (Asia/Seoul)
  static readonly DEFAULT_TIMEZONE = "Asia/Seoul";
  static readonly SCHEDULE_PROMPT =
    "[weekly-knowledge-audit] 지식베이스의 중복·상충·만료 임박 항목을 점검해 정리안을 제안하세요. 어떤 항목도 자동으로 삭제하지 말고, 사람이 확인·승인할 수 있도록 핵심 후보만 간결하게 안내하세요.";

  static isWeeklyAuditSchedule(schedule: { title: string; prompt: string }): boolean {
    return (
      schedule.title.trim() === WeeklyKnowledgeAuditPolicy.SCHEDULE_TITLE ||
      schedule.prompt.includes("[weekly-knowledge-audit]")
    );
  }

  static dailyClientMsgId(scheduleId: string, now: Date): string {
    return `weekly-audit:${scheduleId}:${now.toISOString().slice(0, 10)}`;
  }

  static formatReport(report: KnowledgeReviewReport): string {
    const duplicateLines = report.duplicates.map(
      (item) => `- **${item.title}** (${item.entityKeys.join(", ")}): ${item.summary}`,
    );
    const conflictLines = report.conflicts.map(
      (item) => `- **${item.title}** (${item.entityKeys.join(", ")}): ${item.summary}`,
    );
    const expiringLines = report.expiringSoon.map((item) => {
      const dateNote = item.validTo ? ` · 만료 예정 ${item.validTo.slice(0, 10)}` : "";
      return `- **${item.title}** (${item.entityKeys.join(", ")})${dateNote}: ${item.summary}`;
    });

    if (report.totalCount === 0) {
      return [
        "**주간 지식베이스 점검 결과**",
        `기준 시각(${report.asOf.slice(0, 10)}, 만료 임박 ${report.expiringWithinDays}일 이내) 기준 중복·상충·만료 임박 항목이 발견되지 않았습니다.`,
        "모든 항목은 자동으로 삭제되지 않으며, 정기 점검은 계속 유지됩니다.",
      ].join("\n\n");
    }

    const sections: string[] = [
      `**주간 지식베이스 점검 제안 (총 ${report.totalCount}건)**`,
      "아래 항목은 자동 삭제되지 않았습니다. `/knowledge` 화면에서 내용을 확인한 뒤 통합·교체·연장 또는 보관을 결정해 주세요.",
    ];
    if (duplicateLines.length > 0) {
      sections.push(`### 중복 후보 (${duplicateLines.length}건)\n${duplicateLines.join("\n")}`);
    }
    if (conflictLines.length > 0) {
      sections.push(`### 상충 후보 (${conflictLines.length}건)\n${conflictLines.join("\n")}`);
    }
    if (expiringLines.length > 0) {
      sections.push(`### 만료 임박 후보 (${expiringLines.length}건)\n${expiringLines.join("\n")}`);
    }
    return sections.join("\n\n");
  }
}
