import dns from "node:dns/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BusinessException } from "../src/shared/error/business-exception";
import { HttpLinkPreviewFetcher } from "../src/modules/feed/infrastructure/http-link-preview.fetcher";

describe("HttpLinkPreviewFetcher SSRF 방어 및 OpenGraph 파싱", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("비허용 스킴, URL 자격 증명, 로컬 호스트명을 즉시 차단한다", () => {
    const blockedUrls = [
      "file:///etc/passwd",
      "javascript:alert(1)",
      "ftp://example.org/resource",
      "http://user:pass@example.org/",
      "http://localhost:3000/api",
      "http://api.localhost/internal",
      "http://service.internal/health",
      "http://metadata.google.internal/computeMetadata/v1/",
      "http://127.0.0.1:5432/",
      "http://169.254.169.254/latest/meta-data/",
      "http://10.0.0.1/admin",
      "http://172.16.0.10/",
      "http://192.168.1.1/",
      "http://[::1]:3000/",
    ];

    for (const url of blockedUrls) {
      expect(() => HttpLinkPreviewFetcher.parseAndValidateUrl(url), url).toThrow(BusinessException);
    }
  });

  it("사설·루프백·링크로컬·IPv4 매핑 IPv6 주소를 정확히 차단하고 공인 IP는 허용한다", () => {
    expect(HttpLinkPreviewFetcher.isBlockedIp("127.0.0.1")).toBe(true);
    expect(HttpLinkPreviewFetcher.isBlockedIp("10.12.34.56")).toBe(true);
    expect(HttpLinkPreviewFetcher.isBlockedIp("100.64.0.1")).toBe(true);
    expect(HttpLinkPreviewFetcher.isBlockedIp("172.31.255.254")).toBe(true);
    expect(HttpLinkPreviewFetcher.isBlockedIp("192.168.0.1")).toBe(true);
    expect(HttpLinkPreviewFetcher.isBlockedIp("169.254.169.254")).toBe(true);
    expect(HttpLinkPreviewFetcher.isBlockedIp("::1")).toBe(true);
    expect(HttpLinkPreviewFetcher.isBlockedIp("fc00::1")).toBe(true);
    expect(HttpLinkPreviewFetcher.isBlockedIp("fe80::1")).toBe(true);
    expect(HttpLinkPreviewFetcher.isBlockedIp("::ffff:127.0.0.1")).toBe(true);
    expect(HttpLinkPreviewFetcher.isBlockedIp("::ffff:7f00:1")).toBe(true);

    expect(HttpLinkPreviewFetcher.isBlockedIp("93.184.216.34")).toBe(false);
    expect(HttpLinkPreviewFetcher.isBlockedIp("1.1.1.1")).toBe(false);
    expect(HttpLinkPreviewFetcher.isBlockedIp("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);
  });

  it("DNS 조회 결과에 사설 IP가 포함되면 외부 요청을 보내지 않고 차단한다", async () => {
    vi.spyOn(dns, "lookup").mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.5", family: 4 },
    ] as never);
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const fetcher = new HttpLinkPreviewFetcher();
    await expect(fetcher.fetch("https://example.org/post")).rejects.toThrow(BusinessException);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("리다이렉트 대상이 내부 IP를 가리키면 리다이렉트 단계에서 차단한다", async () => {
    vi.spyOn(dns, "lookup").mockResolvedValue([{ address: "93.184.216.34", family: 4 }] as never);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data/" },
      }),
    );

    const fetcher = new HttpLinkPreviewFetcher();
    await expect(fetcher.fetch("https://example.org/redirect")).rejects.toThrow(BusinessException);
  });

  it("공인 HTML 응답에서 OpenGraph 메타데이터·엔티티 디코딩·상대 이미지 경로를 추출한다", async () => {
    vi.spyOn(dns, "lookup").mockResolvedValue([{ address: "93.184.216.34", family: 4 }] as never);
    const html = `<!doctype html>
      <html>
        <head>
          <title>Fallback Title</title>
          <meta property="og:title" content="Den &amp; Haekii UI &quot;0.3.0&quot;" />
          <meta property="og:description" content="셀프호스트 온톨로지&#39;허브" />
          <meta property="og:image" content="/assets/og-cover.png" />
          <meta property="og:site_name" content="Example Docs" />
        </head>
        <body>Hello</body>
      </html>`;
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(html, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
    );

    const fetcher = new HttpLinkPreviewFetcher();
    const preview = await fetcher.fetch("https://example.org/docs/feed");

    expect(preview).toEqual({
      url: "https://example.org/docs/feed",
      title: 'Den & Haekii UI "0.3.0"',
      description: "셀프호스트 온톨로지'허브",
      imageUrl: "https://example.org/assets/og-cover.png",
      siteName: "Example Docs",
      hostname: "example.org",
    });
  });
});
