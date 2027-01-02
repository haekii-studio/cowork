import { Injectable } from "@nestjs/common";
import { BusinessException } from "../../../shared/error/business-exception";
import {
  assertPublicHttpTarget,
  isBlockedIpAddress,
  parseAndValidatePublicUrl,
  SsrfGuardError,
} from "../../../shared/security/ssrf-guard";
import { FeedErrorCode } from "../application/feed.error-code";
import type { LinkPreviewFetcher } from "../domain/link-preview.fetcher";
import type { FeedLinkPreview } from "../feed.facade";

@Injectable()
export class HttpLinkPreviewFetcher implements LinkPreviewFetcher {
  private static readonly MAX_REDIRECTS = 3;
  private static readonly REQUEST_TIMEOUT_MS = 5000;
  private static readonly MAX_HTML_BYTES = 256 * 1024;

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
            "User-Agent": "FellowLinkPreviewBot/0.1 (+https://github.com/haekii-studio/fellow)",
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
    try {
      return parseAndValidatePublicUrl(rawUrl);
    } catch (err) {
      if (err instanceof SsrfGuardError) {
        throw new BusinessException(FeedErrorCode.LINK_PREVIEW_BLOCKED, err.message);
      }
      throw err;
    }
  }

  static async assertPublicTarget(url: URL): Promise<void> {
    try {
      await assertPublicHttpTarget(url);
    } catch (err) {
      if (err instanceof SsrfGuardError) {
        throw new BusinessException(
          err.reason === "dns_failed"
            ? FeedErrorCode.LINK_PREVIEW_FAILED
            : FeedErrorCode.LINK_PREVIEW_BLOCKED,
          err.message,
        );
      }
      throw err;
    }
  }

  static isBlockedIp(rawIp: string): boolean {
    return isBlockedIpAddress(rawIp);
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
      // 제한 바이트 도달 후 스트림 취소 시 이미 닫힌 리더에서 발생하는 오류는 안전하게 무시한다.
      await reader.cancel().catch((_ignored) => undefined);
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
