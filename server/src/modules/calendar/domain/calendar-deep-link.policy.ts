import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";

export class CalendarDeepLinkPolicy {
  private static readonly MAX_LENGTH = 500;
  private static readonly FORBIDDEN_SCHEME_RE = /(?:^|\/)(?:javascript|data|vbscript):/i;

  static normalize(raw?: string | null): string | null {
    if (raw === undefined || raw === null) return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;

    if (trimmed.length > CalendarDeepLinkPolicy.MAX_LENGTH) {
      throw new DomainRuleViolation(
        `딥링크 경로는 ${CalendarDeepLinkPolicy.MAX_LENGTH}자를 초과할 수 없습니다.`,
        [{ field: "deepLinkPath", message: "딥링크 길이를 확인하세요." }],
      );
    }

    if (CalendarDeepLinkPolicy.hasControlChar(trimmed) || trimmed.includes("\\")) {
      throw new DomainRuleViolation("딥링크 경로에 허용되지 않는 문자가 포함되어 있습니다.", [
        { field: "deepLinkPath", message: "제어 문자 및 백슬래시는 사용할 수 없습니다." },
      ]);
    }

    // 오픈 리다이렉트 방지를 위해 '/'로 시작하는 동일 오리진 상대 경로만 허용한다.
    if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
      throw new DomainRuleViolation("딥링크 경로는 슬래시(/)로 시작하는 상대 경로여야 합니다.", [
        { field: "deepLinkPath", message: "예: /requests/123" },
      ]);
    }

    if (CalendarDeepLinkPolicy.FORBIDDEN_SCHEME_RE.test(trimmed)) {
      throw new DomainRuleViolation("딥링크 경로에 외부 스킴을 포함할 수 없습니다.", [
        { field: "deepLinkPath", message: "안전한 상대 경로를 입력하세요." },
      ]);
    }

    try {
      const parsed = new URL(trimmed, "https://fellow.local");
      if (parsed.origin !== "https://fellow.local") {
        throw new DomainRuleViolation("딥링크 경로는 동일 오리진 상대 경로여야 합니다.", [
          { field: "deepLinkPath", message: "외부 주소는 허용되지 않습니다." },
        ]);
      }
    } catch (err) {
      if (err instanceof DomainRuleViolation) throw err;
      throw new DomainRuleViolation("유효하지 않은 딥링크 경로입니다.", [
        { field: "deepLinkPath", message: "예: /requests/123" },
      ]);
    }

    return trimmed;
  }

  private static hasControlChar(value: string): boolean {
    for (let i = 0; i < value.length; i += 1) {
      const code = value.charCodeAt(i);
      if (code <= 0x1f || code === 0x7f) return true;
    }
    return false;
  }
}
