/**
 * PostgreSQL LIKE/ILIKE 패턴의 메타문자(`\`, `%`, `_`)를 이스케이프해
 * 사용자 입력이 의도치 않은 와일드카드 매칭이나 과도한 스캔을 유발하지 않도록 합니다.
 */
export function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, "\\$&");
}
