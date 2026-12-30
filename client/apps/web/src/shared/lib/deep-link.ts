/**
 * 앱 내부 딥링크 경로를 검증합니다.
 * 외부 URL, 프로토콜 상대 경로(//), 백슬래시(\)를 차단하고 안전하지 않으면 /inbox로 폴백합니다.
 */
export function sanitizeDeepLinkPath(raw: string | null | undefined, fallback = "/inbox"): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback;
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return fallback;
    }
  }
  return trimmed;
}
