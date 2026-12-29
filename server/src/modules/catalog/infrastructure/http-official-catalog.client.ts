import { Injectable, Logger } from "@nestjs/common";
import { z } from "zod";
import {
  assertPublicHttpTarget,
  parseAndValidatePublicUrl,
} from "../../../shared/security/ssrf-guard";
import type {
  OfficialCatalogClientPort,
  OfficialCatalogEntry,
  OfficialCatalogFetchResult,
} from "../domain/official-catalog/official-catalog.client.port";

/**
 * 토큰 없이 공식 카탈로그 URL(HTTPS JSON)을 조회하는 어댑터입니다.
 * 미설정·잘못된 URL·네트워크 오류·스키마 불일치는 모두 예외 대신 상태 객체로 격리해 부팅과 런타임을 보호합니다.
 */
@Injectable()
export class HttpOfficialCatalogClient implements OfficialCatalogClientPort {
  private static readonly REQUEST_TIMEOUT_MS = 10_000;
  private static readonly MAX_ENTRIES = 200;

  private static readonly FILE_SCHEMA = z
    .object({
      relPath: z.string().trim().min(1).max(240),
      content: z.string().optional(),
      contentBase64: z.string().optional(),
      mimeType: z.string().trim().max(120).optional(),
      isBinary: z.boolean().optional(),
      executable: z.boolean().optional(),
    })
    .refine(
      (v) => typeof v.content === "string" || typeof v.contentBase64 === "string",
      "content 또는 contentBase64가 필요합니다.",
    );

  private static readonly ENTRY_SCHEMA = z.object({
    itemType: z.enum(["guide", "skill", "mcp", "bundle", "app"]),
    slug: z.string().trim().min(2).max(64),
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(500),
    version: z.string().trim().min(1).max(40).default("0.1.0"),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
    iconUrl: z.string().trim().url().nullable().default(null),
    homepageUrl: z.string().trim().url().nullable().default(null),
    contentBody: z.string().nullable().default(null),
    files: z.array(HttpOfficialCatalogClient.FILE_SCHEMA).max(200).default([]),
    spec: z.record(z.string(), z.unknown()).default({}),
    launchUrl: z.string().trim().url().optional(),
    adminUrl: z.string().trim().url().nullable().optional(),
    mcpUrl: z.string().trim().url().nullable().optional(),
    authMode: z.enum(["none", "oauth"]).optional(),
    capabilities: z.array(z.enum(["ui", "mcp", "a2ui", "skill"])).max(4).optional(),
  });

  private static readonly INDEX_SCHEMA = z.object({
    entries: z.array(HttpOfficialCatalogClient.ENTRY_SCHEMA).max(HttpOfficialCatalogClient.MAX_ENTRIES),
  });

  private readonly logger = new Logger(HttpOfficialCatalogClient.name);

  async fetchIndex(url: string | undefined | null): Promise<OfficialCatalogFetchResult> {
    const trimmed = url?.trim() ?? "";
    if (!trimmed) {
      return {
        status: "disabled",
        url: null,
        entries: [],
        errorMessage: null,
      };
    }

    let safeUrl: URL;
    try {
      safeUrl = parseAndValidatePublicUrl(trimmed);
      await assertPublicHttpTarget(safeUrl);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`공식 카탈로그 URL 검증 실패 (부팅 영향 없음): ${message}`);
      return {
        status: "error",
        url: trimmed,
        entries: [],
        errorMessage: message,
      };
    }

    try {
      const response = await fetch(safeUrl.toString(), {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
        redirect: "error",
        signal: AbortSignal.timeout(HttpOfficialCatalogClient.REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        const message = `공식 카탈로그 응답 오류 (HTTP ${response.status})`;
        this.logger.warn(`${message}: ${safeUrl.toString()}`);
        return {
          status: "error",
          url: safeUrl.toString(),
          entries: [],
          errorMessage: message,
        };
      }

      const rawJson = (await response.json()) as unknown;
      const parsed = HttpOfficialCatalogClient.INDEX_SCHEMA.safeParse(rawJson);
      if (!parsed.success) {
        const message = "공식 카탈로그 인덱스 스키마가 올바르지 않습니다.";
        this.logger.warn(`${message}: ${parsed.error.message}`);
        return {
          status: "error",
          url: safeUrl.toString(),
          entries: [],
          errorMessage: message,
        };
      }

      return {
        status: "ok",
        url: safeUrl.toString(),
        entries: parsed.data.entries as OfficialCatalogEntry[],
        errorMessage: null,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`공식 카탈로그 구독 실패 (격리됨): ${message}`);
      return {
        status: "error",
        url: safeUrl.toString(),
        entries: [],
        errorMessage: message,
      };
    }
  }
}
