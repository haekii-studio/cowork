import dns from "node:dns/promises";
import net from "node:net";
import { Injectable } from "@nestjs/common";
import { BusinessException } from "../../../shared/error/business-exception";
import { FeedErrorCode } from "../application/feed.error-code";
import type { LinkPreviewFetcher } from "../domain/link-preview.fetcher";
import type { FeedLinkPreview } from "../feed.facade";

@Injectable()
export class HttpLinkPreviewFetcher implements LinkPreviewFetcher {
  private static readonly MAX_REDIRECTS = 3;
  private static readonly REQUEST_TIMEOUT_MS = 5000;
  private static readonly MAX_HTML_BYTES = 256 * 1024;
  private static readonly BLOCKED_HOSTNAMES = new Set([
    "localhost",
    "localhost.localdomain",
    "0.0.0.0",
    "metadata.google.internal",
    "metadata",
  ]);
  private static readonly BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".arpa"];

  async fetch(rawUrl: string): Promise<FeedLinkPreview> {
    let currentUrl = HttpLinkPreviewFetcher.parseAndValidateUrl(rawUrl);

    for (let hop = 0; hop <= HttpLinkPreviewFetcher.MAX_REDIRECTS; hop += 1) {
      await HttpLinkPreviewFetcher.assertPublicTarget(currentUrl);

      let response: Response;
      try {
        response = await fetch(currentUrl.toString(), {
          method: "GET",
          redirect: "manual",
          signal: AbortSignal.timeout(HttpLinkPreviewFetcher.REQUEST_TIMEOUT_MS),
          headers: {
            "User-Agent": "DenLinkPreviewBot/0.1 (+https://github.com/haekii-studio/den)",
            Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
          },
        });
      } catch (err) {
        if (err instanceof BusinessException) throw err;
        throw new BusinessException(
          FeedErrorCode.LINK_PREVIEW_FAILED,
          "대상 URL에 연결하지 못했거나 응답 시간이 초과되었습니다.",
        );
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location || hop === HttpLinkPreviewFetcher.MAX_REDIRECTS) {
          throw new BusinessException(
            FeedErrorCode.LINK_PREVIEW_FAILED,
            "리다이렉트 횟수가 초과되었거나 대상 주소가 올바르지 않습니다.",
          );
        }
        currentUrl = HttpLinkPreviewFetcher.parseAndValidateUrl(
          new URL(location, currentUrl).toString(),
        );
        continue;
      }

      if (!response.ok) {
        throw new BusinessException(
          FeedErrorCode.LINK_PREVIEW_FAILED,
          `대상 페이지가 HTTP ${response.status} 상태를 반환했습니다.`,
        );
      }

      const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
      if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
        return {
          url: currentUrl.toString(),
          title: currentUrl.hostname,
          description: "",
          imageUrl: null,
          siteName: currentUrl.hostname,
          hostname: currentUrl.hostname,
        };
      }

      const html = await HttpLinkPreviewFetcher.readLimitedText(
        response,
        HttpLinkPreviewFetcher.MAX_HTML_BYTES,
      );
      return HttpLinkPreviewFetcher.parseHtmlMetadata(currentUrl, html);
    }

    throw new BusinessException(FeedErrorCode.LINK_PREVIEW_FAILED);
  }

  static parseAndValidateUrl(rawUrl: string): URL {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl.trim());
    } catch {
      throw new BusinessException(
        FeedErrorCode.LINK_PREVIEW_BLOCKED,
        "유효한 HTTP(S) URL 형식이 아닙니다.",
      );
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new BusinessException(
        FeedErrorCode.LINK_PREVIEW_BLOCKED,
        "HTTP 또는 HTTPS 프로토콜만 미리보기를 지원합니다.",
      );
    }

    if (parsed.username || parsed.password) {
      throw new BusinessException(
        FeedErrorCode.LINK_PREVIEW_BLOCKED,
        "인증 정보가 포함된 URL은 미리보기를 가져올 수 없습니다.",
      );
    }

    const hostname = HttpLinkPreviewFetcher.stripIpv6Brackets(parsed.hostname.toLowerCase());
    if (
      !hostname ||
      HttpLinkPreviewFetcher.BLOCKED_HOSTNAMES.has(hostname) ||
      HttpLinkPreviewFetcher.BLOCKED_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
    ) {
      throw new BusinessException(FeedErrorCode.LINK_PREVIEW_BLOCKED);
    }

    if (net.isIP(hostname) !== 0 && HttpLinkPreviewFetcher.isBlockedIp(hostname)) {
      throw new BusinessException(FeedErrorCode.LINK_PREVIEW_BLOCKED);
    }

    return parsed;
  }

  static async assertPublicTarget(url: URL): Promise<void> {
    const hostname = HttpLinkPreviewFetcher.stripIpv6Brackets(url.hostname.toLowerCase());
    if (net.isIP(hostname) !== 0) {
      if (HttpLinkPreviewFetcher.isBlockedIp(hostname)) {
        throw new BusinessException(FeedErrorCode.LINK_PREVIEW_BLOCKED);
      }
      return;
    }

    let records: Array<{ address: string; family: number }>;
    try {
      records = await dns.lookup(hostname, { all: true, verbatim: true });
    } catch {
      throw new BusinessException(
        FeedErrorCode.LINK_PREVIEW_FAILED,
        "대상 호스트의 DNS 주소를 확인할 수 없습니다.",
      );
    }

    if (records.length === 0) {
      throw new BusinessException(FeedErrorCode.LINK_PREVIEW_BLOCKED);
    }

    for (const record of records) {
      if (HttpLinkPreviewFetcher.isBlockedIp(record.address)) {
        throw new BusinessException(FeedErrorCode.LINK_PREVIEW_BLOCKED);
      }
    }
  }

  static isBlockedIp(rawIp: string): boolean {
    const ip = HttpLinkPreviewFetcher.stripIpv6Brackets(rawIp.trim().toLowerCase());
    const family = net.isIP(ip);
    if (family === 4) {
      return HttpLinkPreviewFetcher.isBlockedIpv4(ip);
    }
    if (family === 6) {
      return HttpLinkPreviewFetcher.isBlockedIpv6(ip);
    }
    return true;
  }

  static parseHtmlMetadata(baseUrl: URL, html: string): FeedLinkPreview {
    const metaTags = new Map<string, string>();
    const metaRegex = /<meta\s+([^>]*?)\/?\s*>/gi;
    let match: RegExpExecArray | null;
    while ((match = metaRegex.exec(html)) !== null) {
      const attrs = HttpLinkPreviewFetcher.parseAttributes(match[1] ?? "");
      const key = (attrs.property ?? attrs.name ?? "").trim().toLowerCase();
      const content = attrs.content?.trim();
      if (key && content && !metaTags.has(key)) {
        metaTags.set(key, HttpLinkPreviewFetcher.decodeHtmlEntities(content));
      }
    }

    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    const docTitle = titleMatch?.[1]
      ? HttpLinkPreviewFetcher.decodeHtmlEntities(titleMatch[1].replace(/\s+/g, " ").trim())
      : "";

    const title = (
      metaTags.get("og:title") ||
      metaTags.get("twitter:title") ||
      docTitle ||
      baseUrl.hostname
    ).slice(0, 300);

    const description = (
      metaTags.get("og:description") ||
      metaTags.get("twitter:description") ||
      metaTags.get("description") ||
      ""
    ).slice(0, 600);

    const siteName = (metaTags.get("og:site_name") || baseUrl.hostname).slice(0, 120) || null;
    const rawImage = metaTags.get("og:image") || metaTags.get("twitter:image") || null;
    let imageUrl: string | null = null;
    if (rawImage) {
      try {
        const resolved = new URL(rawImage, baseUrl);
        if (resolved.protocol === "http:" || resolved.protocol === "https:") {
          imageUrl = resolved.toString().slice(0, 2048);
        }
      } catch {
        imageUrl = null;
      }
    }

    return {
      url: baseUrl.toString(),
      title,
      description,
      imageUrl,
      siteName,
      hostname: baseUrl.hostname,
    };
  }

  private static stripIpv6Brackets(host: string): string {
    if (host.startsWith("[") && host.endsWith("]")) {
      return host.slice(1, -1);
    }
    return host;
  }

  private static isBlockedIpv4(ip: string): boolean {
    const parts = ip.split(".").map((segment) => Number(segment));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b, c] = parts as [number, number, number, number];
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
    if (a === 127) return true; // 127.0.0.0/8 (loopback)
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local & cloud metadata)
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
    if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
    if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
    if (a >= 224) return true; // multicast & reserved (224.0.0.0/4, 240.0.0.0/4)
    return false;
  }

  private static isBlockedIpv6(ip: string): boolean {
    const withoutZone = ip.includes("%") ? ip.slice(0, ip.indexOf("%")) : ip;
    if (withoutZone === "::" || withoutZone === "::1") return true;

    const mappedDotted = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i.exec(withoutZone);
    if (mappedDotted?.[1]) {
      return HttpLinkPreviewFetcher.isBlockedIpv4(mappedDotted[1]);
    }

    const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(withoutZone);
    if (mappedHex?.[1] && mappedHex[2]) {
      const hi = parseInt(mappedHex[1], 16);
      const lo = parseInt(mappedHex[2], 16);
      const v4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return HttpLinkPreviewFetcher.isBlockedIpv4(v4);
    }

    const groups = HttpLinkPreviewFetcher.expandIpv6Groups(withoutZone);
    if (!groups) return true;

    const first = groups[0]!;
    if (groups.every((g) => g === 0)) return true; // ::
    if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true; // ::1
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    if (first === 0x2001 && groups[1] === 0x0db8) return true; // 2001:db8::/32 documentation
    if (
      first === 0x0064 &&
      groups[1] === 0xff9b &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0
    ) {
      return true; // 64:ff9b::/96 NAT64
    }
    if (
      groups[0] === 0 &&
      groups[1] === 0 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0xffff
    ) {
      const hi = groups[6]!;
      const lo = groups[7]!;
      const v4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return HttpLinkPreviewFetcher.isBlockedIpv4(v4);
    }

    return false;
  }

  private static expandIpv6Groups(ip: string): number[] | null {
    const halves = ip.split("::");
    if (halves.length > 2) return null;

    const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
    const right = halves[1] ? halves[1].split(":").filter(Boolean) : [];

    if (halves.length === 1) {
      if (left.length !== 8) return null;
      return left.map((g) => parseInt(g, 16));
    }

    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    const expanded = [...left, ...Array<string>(missing).fill("0"), ...right];
    if (expanded.length !== 8) return null;
    const numbers = expanded.map((g) => parseInt(g, 16));
    if (numbers.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) return null;
    return numbers;
  }

  private static async readLimitedText(response: Response, maxBytes: number): Promise<string> {
    if (!response.body) {
      return "";
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    try {
      while (total < maxBytes) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        const remaining = maxBytes - total;
        const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
        chunks.push(slice);
        total += slice.byteLength;
        if (value.byteLength >= remaining) break;
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }

    return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
  }

  private static parseAttributes(attrSource: string): Record<string, string> {
    const result: Record<string, string> = {};
    const regex = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(attrSource)) !== null) {
      const key = match[1]?.toLowerCase();
      const val = match[2] ?? match[3] ?? match[4] ?? "";
      if (key) {
        result[key] = val;
      }
    }
    return result;
  }

  private static decodeHtmlEntities(input: string): string {
    return input
      .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : "";
      })
      .replace(/&#(\d+);/g, (_, dec: string) => {
        const code = parseInt(dec, 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : "";
      })
      .replace(/&quot;/gi, '"')
      .replace(/&apos;|&#39;/gi, "'")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&");
  }
}
