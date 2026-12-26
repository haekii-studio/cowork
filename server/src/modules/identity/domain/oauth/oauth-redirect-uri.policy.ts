import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { OAuthScope } from "../../identity.facade";

/**
 * OAuth 2.1(RFC 8252 · RFC 7591 · RFC 9728)의 리다이렉트 URI, 스코프, resource 바인딩을 검증하는 순수 정책입니다.
 */
export class OAuthRedirectUriPolicy {
  private static readonly BLOCKED_SCHEMES = new Set([
    "javascript:",
    "data:",
    "vbscript:",
    "file:",
    "blob:",
    "ftp:",
  ]);

  private static readonly LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

  private static readonly CUSTOM_SCHEME_PATTERN = /^[a-z][a-z0-9+.-]{1,31}:$/i;

  static isAllowedRedirectUri(rawUri: string): boolean {
    const trimmed = rawUri.trim();
    if (!trimmed || trimmed.length > 500 || trimmed.includes("#")) {
      return false;
    }
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return false;
    }

    const protocol = parsed.protocol.toLowerCase();
    if (OAuthRedirectUriPolicy.BLOCKED_SCHEMES.has(protocol)) {
      return false;
    }
    if (protocol === "https:") {
      return Boolean(parsed.hostname);
    }
    if (protocol === "http:") {
      return OAuthRedirectUriPolicy.LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
    }
    // 네이티브·IDE 클라이언트(cursor:, vscode:, claude:, antigravity: 등)의 커스텀 스킴을 허용합니다.
    return OAuthRedirectUriPolicy.CUSTOM_SCHEME_PATTERN.test(protocol);
  }

  static assertValidRedirectUris(uris: ReadonlyArray<string>): string[] {
    const normalized = Array.from(new Set(uris.map((u) => u.trim()).filter(Boolean)));
    if (normalized.length === 0) {
      throw new DomainRuleViolation("최소 1개 이상의 redirect_uri를 등록해야 합니다.");
    }
    for (const uri of normalized) {
      if (!OAuthRedirectUriPolicy.isAllowedRedirectUri(uri)) {
        throw new DomainRuleViolation(
          `허용되지 않는 redirect_uri입니다: ${uri} (https, 루프백 http, 안전한 커스텀 스킴만 허용되며 # 프래그먼트는 금지됩니다)`,
        );
      }
    }
    return normalized;
  }

  static parseRequestedScopes(
    rawScope: string | undefined,
    fallback: ReadonlyArray<OAuthScope>,
    allowed: ReadonlyArray<OAuthScope>,
  ): OAuthScope[] {
    if (!rawScope || !rawScope.trim()) {
      return Array.from(new Set(fallback));
    }
    const allowedSet = new Set<string>(allowed);
    const tokens = rawScope
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const matched = tokens.filter((t): t is OAuthScope => allowedSet.has(t));
    if (matched.length === 0 || matched.length !== tokens.length) {
      const unknown = tokens.filter((t) => !allowedSet.has(t));
      throw new DomainRuleViolation(
        `지원하지 않는 OAuth 스코프가 포함되어 있습니다: ${unknown.join(", ")}`,
      );
    }
    return Array.from(new Set(matched));
  }

  static matchesResource(resource: string | undefined, publicUrl: string): boolean {
    if (!resource || !resource.trim()) {
      return true;
    }
    const cleanPublic = publicUrl.replace(/\/+$/, "");
    let target: URL;
    let base: URL;
    try {
      target = new URL(resource.trim());
      base = new URL(cleanPublic);
    } catch {
      return false;
    }
    if (target.origin !== base.origin) {
      return false;
    }
    const cleanPath = target.pathname.replace(/\/+$/, "");
    return cleanPath === "" || cleanPath === "/mcp" || cleanPath.startsWith("/mcp/");
  }
}
