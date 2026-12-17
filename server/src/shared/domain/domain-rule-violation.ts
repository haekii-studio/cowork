/**
 * 프레임워크·HTTP를 모르는 순수 도메인 불변식 위반 예외입니다.
 */
export class DomainRuleViolation extends Error {
  readonly violations: ReadonlyArray<{ field?: string; message: string }>;

  constructor(
    message: string,
    violations?: ReadonlyArray<{ field?: string; message: string }>,
  ) {
    super(message);
    this.name = "DomainRuleViolation";
    this.violations = violations ?? [{ message }];
  }
}
