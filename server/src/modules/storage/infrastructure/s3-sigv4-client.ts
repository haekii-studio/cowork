import crypto from "node:crypto";
import { Injectable } from "@nestjs/common";
import {
  assertPublicHttpTarget,
  parseAndValidatePublicUrl,
  SsrfGuardError,
} from "../../../shared/security/ssrf-guard";

/**
 * 외부 의존성 없이 Node.js crypto와 fetch로 AWS SigV4 서명 요청을 수행하는 S3 · R2 클라이언트입니다.
 */
@Injectable()
export class S3SigV4Client {
  private static readonly REQUEST_TIMEOUT_MS = 15_000;
  private static readonly PROBE_TIMEOUT_MS = 8_000;
  private static readonly PROBE_PAYLOAD = "fellow-storage-probe";

  async validateEndpoint(driver: RemoteStorageDriver, endpoint: string): Promise<URL> {
    const trimmed = endpoint.trim();
    if (!trimmed) {
      throw new Error("엔드포인트 URL이 비어 있습니다.");
    }
    if (driver === "custom") {
      let targetUrl: URL;
      try {
        targetUrl = new URL(trimmed);
      } catch {
        throw new Error("유효한 HTTP(S) 엔드포인트 URL인지 확인해 주세요.");
      }
      if (targetUrl.protocol !== "http:" && targetUrl.protocol !== "https:") {
        throw new Error("HTTP 또는 HTTPS 프로토콜만 허용됩니다.");
      }
      const host = targetUrl.hostname.toLowerCase().replace(/^\[|\]$/g, "");
      if (
        host === "169.254.169.254" ||
        host === "metadata.google.internal" ||
        host === "metadata" ||
        host.startsWith("169.254.")
      ) {
        throw new Error("클라우드 메타데이터 주소는 허용되지 않습니다.");
      }
      return targetUrl;
    }

    try {
      const targetUrl = parseAndValidatePublicUrl(trimmed);
      await assertPublicHttpTarget(targetUrl);
      return targetUrl;
    } catch (err) {
      if (err instanceof SsrfGuardError) {
        throw new Error(err.message, { cause: err });
      }
      throw new Error("유효한 엔드포인트 URL인지 확인해 주세요.", { cause: err });
    }
  }

  buildObjectUrl(config: S3ClientConfig, objectKey: string): URL {
    const parsed = new URL(config.endpoint.trim());
    const bucket = config.bucket.trim();
    const encodedBucket = S3SigV4Client.encodeRfc3986(bucket);
    const encodedKey = objectKey
      .replace(/^\/+/, "")
      .split("/")
      .filter(Boolean)
      .map((seg) => S3SigV4Client.encodeRfc3986(seg))
      .join("/");

    const rawBasePath = parsed.pathname.replace(/\/+$/, "");
    const lowerHost = parsed.hostname.toLowerCase();
    // Cloudflare R2 인증서는 *.r2.cloudflarestorage.com 단일 와일드카드만 커버하므로
    // <bucket>.<account>.r2.cloudflarestorage.com virtual-host를 피하고 path-style을 강제합니다.
    const usePathStyle =
      config.driver === "r2" ||
      config.pathStyle ||
      lowerHost.endsWith(".r2.cloudflarestorage.com");

    const url = new URL(parsed.origin);
    if (usePathStyle) {
      const bucketSuffix = `/${bucket}`;
      const basePath = rawBasePath.endsWith(bucketSuffix)
        ? rawBasePath.slice(0, -bucketSuffix.length)
        : rawBasePath;
      url.pathname = `${basePath}/${encodedBucket}/${encodedKey}`;
    } else {
      url.hostname = `${bucket}.${parsed.hostname}`;
      url.pathname = `${rawBasePath}/${encodedKey}`;
    }
    url.search = "";
    url.hash = "";
    return url;
  }

  signHeaders(params: {
    method: string;
    url: URL;
    region: string;
    accessKeyId: string;
    secretAccessKey: string;
    payloadSha256: string;
    now: Date;
  }): Record<string, string> {
    const amzDate = S3SigV4Client.formatAmzDate(params.now);
    const dateStamp = amzDate.slice(0, 8);
    const region = params.region.trim() || "auto";
    const service = "s3";
    const host = params.url.host;
    const canonicalUri = params.url.pathname || "/";
    const canonicalQueryString = S3SigV4Client.buildCanonicalQueryString(params.url);

    const canonicalHeaders =
      `host:${host}\n` +
      `x-amz-content-sha256:${params.payloadSha256}\n` +
      `x-amz-date:${amzDate}\n`;
    const signedHeaders = "host;x-amz-content-sha256;x-amz-date";

    const canonicalRequest = [
      params.method.toUpperCase(),
      canonicalUri,
      canonicalQueryString,
      canonicalHeaders,
      signedHeaders,
      params.payloadSha256,
    ].join("\n");

    const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      credentialScope,
      S3SigV4Client.sha256Hex(canonicalRequest),
    ].join("\n");

    const kDate = S3SigV4Client.hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
    const kRegion = S3SigV4Client.hmacSha256(kDate, region);
    const kService = S3SigV4Client.hmacSha256(kRegion, service);
    const kSigning = S3SigV4Client.hmacSha256(kService, "aws4_request");
    const signature = crypto
      .createHmac("sha256", kSigning)
      .update(stringToSign, "utf8")
      .digest("hex");

    return {
      host,
      "x-amz-content-sha256": params.payloadSha256,
      "x-amz-date": amzDate,
      Authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    };
  }

  async headObject(config: S3ClientConfig, objectKey: string): Promise<boolean> {
    const res = await this.sendSigned(config, "HEAD", objectKey);
    if (res.status === 200) return true;
    if (res.status === 404) return false;
    throw await S3SigV4Client.toResponseError("HEAD", res);
  }

  async getObject(
    config: S3ClientConfig,
    objectKey: string,
    timeoutMs?: number,
  ): Promise<Buffer | null> {
    const res = await this.sendSigned(config, "GET", objectKey, undefined, undefined, timeoutMs);
    if (res.status === 404) return null;
    if (!res.ok) {
      throw await S3SigV4Client.toResponseError("GET", res);
    }
    const arrayBuf = await res.arrayBuffer();
    return Buffer.from(arrayBuf);
  }

  async putObject(
    config: S3ClientConfig,
    objectKey: string,
    buffer: Buffer,
    options?: { contentType?: string; cacheControl?: string; timeoutMs?: number },
  ): Promise<void> {
    const extraHeaders: Record<string, string> = {
      "content-type": options?.contentType ?? "application/octet-stream",
    };
    if (options?.cacheControl) {
      extraHeaders["cache-control"] = options.cacheControl;
    }
    const res = await this.sendSigned(
      config,
      "PUT",
      objectKey,
      buffer,
      extraHeaders,
      options?.timeoutMs,
    );
    if (!res.ok) {
      throw await S3SigV4Client.toResponseError("PUT", res);
    }
  }

  async deleteObject(
    config: S3ClientConfig,
    objectKey: string,
    timeoutMs?: number,
  ): Promise<void> {
    const res = await this.sendSigned(config, "DELETE", objectKey, undefined, undefined, timeoutMs);
    if (res.status === 200 || res.status === 204 || res.status === 404) {
      return;
    }
    throw await S3SigV4Client.toResponseError("DELETE", res);
  }

  async probeReadWrite(
    config: S3ClientConfig,
    probeKey: string,
  ): Promise<{ ok: boolean; message: string }> {
    try {
      await this.validateEndpoint(config.driver, config.endpoint);
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : "유효한 엔드포인트 URL인지 확인해 주세요.",
      };
    }

    const payload = Buffer.from(S3SigV4Client.PROBE_PAYLOAD, "utf8");
    let uploaded = false;
    try {
      await this.putObject(config, probeKey, payload, {
        contentType: "text/plain; charset=utf-8",
        timeoutMs: S3SigV4Client.PROBE_TIMEOUT_MS,
      });
      uploaded = true;

      const downloaded = await this.getObject(config, probeKey, S3SigV4Client.PROBE_TIMEOUT_MS);
      if (!downloaded || downloaded.toString("utf8") !== S3SigV4Client.PROBE_PAYLOAD) {
        return {
          ok: false,
          message: "버킷에 쓴 테스트 파일을 다시 읽었지만 내용이 일치하지 않았어요.",
        };
      }
      return {
        ok: true,
        message: "버킷 쓰기·읽기·삭제 권한을 모두 확인했어요.",
      };
    } catch (err) {
      return {
        ok: false,
        message: S3SigV4Client.formatKoreanProbeError(err),
      };
    } finally {
      if (uploaded) {
        await this.deleteObject(config, probeKey, S3SigV4Client.PROBE_TIMEOUT_MS).catch(
          (_ignored) => {
            // 테스트용 임시 파일 정리 실패는 본 연결 판정 결과를 덮지 않도록 로그 없이 무시합니다.
          },
        );
      }
    }
  }

  private async sendSigned(
    config: S3ClientConfig,
    method: "HEAD" | "GET" | "PUT" | "DELETE",
    objectKey: string,
    body?: Buffer,
    extraHeaders?: Record<string, string>,
    timeoutMsOverride?: number,
  ): Promise<Response> {
    await this.validateEndpoint(config.driver, config.endpoint);
    const url = this.buildObjectUrl(config, objectKey);
    const payloadSha256 = body
      ? S3SigV4Client.sha256Hex(body)
      : S3SigV4Client.sha256Hex(Buffer.alloc(0));
    const authHeaders = this.signHeaders({
      method,
      url,
      region: config.region,
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
      payloadSha256,
      now: new Date(),
    });
    const headers: Record<string, string> = {
      ...authHeaders,
      ...(extraHeaders ?? {}),
    };
    const timeoutMs =
      timeoutMsOverride ??
      (method === "HEAD" ? S3SigV4Client.PROBE_TIMEOUT_MS : S3SigV4Client.REQUEST_TIMEOUT_MS);

    return fetch(url, {
      method,
      headers,
      body: body ? new Uint8Array(body) : undefined,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
  }

  private static encodeRfc3986(value: string): string {
    return encodeURIComponent(value).replace(
      /[!'()*]/g,
      (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
    );
  }

  private static buildCanonicalQueryString(url: URL): string {
    const entries: Array<[string, string]> = [];
    url.searchParams.forEach((v, k) => {
      entries.push([S3SigV4Client.encodeRfc3986(k), S3SigV4Client.encodeRfc3986(v)]);
    });
    entries.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
    return entries.map(([k, v]) => `${k}=${v}`).join("&");
  }

  private static formatAmzDate(date: Date): string {
    return date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  }

  private static sha256Hex(data: Buffer | string): string {
    return crypto.createHash("sha256").update(data).digest("hex");
  }

  private static hmacSha256(key: Buffer | string, data: string): Buffer {
    return crypto.createHmac("sha256", key).update(data, "utf8").digest();
  }

  private static async toResponseError(method: string, res: Response): Promise<Error> {
    let code = "";
    try {
      const text = await res.text();
      const match = /<Code>([^<]+)<\/Code>/.exec(text);
      if (match?.[1]) {
        code = match[1].trim();
      }
    } catch {
      // 오류 본문 파싱 실패 시 HTTP 상태 코드만 사용합니다.
    }
    const suffix = code ? ` (${code})` : "";
    const err = new Error(`S3 ${method} 요청 실패: HTTP ${res.status}${suffix}`);
    (err as Error & { status?: number; code?: string }).status = res.status;
    (err as Error & { status?: number; code?: string }).code = code || undefined;
    return err;
  }

  private static formatKoreanProbeError(err: unknown): string {
    const e = err as { status?: number; code?: string; message?: string };
    if (e.code === "SignatureDoesNotMatch" || e.code === "InvalidAccessKeyId") {
      return `인증 키가 올바르지 않아요 (${e.code}). Access Key ID와 Secret Access Key를 확인해 주세요.`;
    }
    if (e.code === "NoSuchBucket" || e.status === 404) {
      return `버킷을 찾을 수 없어요 (HTTP ${e.status ?? 404}${e.code ? ` · ${e.code}` : ""}). 버킷 이름과 엔드포인트를 확인해 주세요.`;
    }
    if (e.status === 403 || e.code === "AccessDenied") {
      return `버킷 접근 권한이 거부되었어요 (HTTP ${e.status ?? 403}${e.code ? ` · ${e.code}` : ""}). 토큰에 읽기·쓰기 권한이 있는지 확인해 주세요.`;
    }
    if (typeof e.status === "number") {
      return `스토리지 응답 오류 (HTTP ${e.status}${e.code ? ` · ${e.code}` : ""}).`;
    }
    if (e.message) {
      return `엔드포인트에 연결하지 못했어요: ${e.message}`;
    }
    return "엔드포인트에 연결하지 못했어요. 주소와 네트워크 상태를 확인해 주세요.";
  }
}

export type RemoteStorageDriver = "s3" | "r2" | "custom";

export interface S3ClientConfig {
  driver: RemoteStorageDriver;
  bucket: string;
  region: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  pathStyle: boolean;
}
