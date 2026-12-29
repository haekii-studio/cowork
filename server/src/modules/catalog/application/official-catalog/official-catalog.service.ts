import crypto from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { scanSecretsInText } from "../../../../shared/domain/secret-scanner";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { AppManifest } from "../../domain/app/app-manifest";
import { APP_REPOSITORY_TOKEN, type AppRepository } from "../../domain/app/app.repository";
import { CatalogItem } from "../../domain/item/catalog-item";
import {
  CATALOG_ITEM_REPOSITORY_TOKEN,
  type CatalogItemRepository,
  type SkillFileInput,
} from "../../domain/item/catalog-item.repository";
import {
  OFFICIAL_CATALOG_CLIENT_TOKEN,
  type OfficialCatalogClientPort,
  type OfficialCatalogEntry,
} from "../../domain/official-catalog/official-catalog.client.port";
import {
  ARTIFACT_BLOB_STORAGE_TOKEN,
  type ArtifactBlobStoragePort,
} from "../../domain/storage/artifact-blob-storage.port";
import { prepareSkillFilePayloads } from "../../domain/storage/skill-file-payload.policy";
import type {
  OfficialCatalogStatusView,
  OfficialCatalogSubscriptionState,
  OfficialCatalogSyncResultView,
} from "./official-catalog.views";

/**
 * 해키스튜디오 공식 카탈로그 URL 1곳을 토큰 없이 구독하는 서비스입니다.
 * URL 미설정이나 원격 장애는 부팅 및 워크스페이스 운영에 영향을 주지 않도록 내부 상태로 격리합니다.
 */
@Injectable()
export class OfficialCatalogService {
  private readonly logger = new Logger(OfficialCatalogService.name);
  private lastStatus: OfficialCatalogSubscriptionState = "idle";
  private lastCheckedAt: string | null = null;
  private lastError: string | null = null;
  private entryCount = 0;

  constructor(
    @Inject(OFFICIAL_CATALOG_CLIENT_TOKEN)
    private readonly client: OfficialCatalogClientPort,
    @Inject(CATALOG_ITEM_REPOSITORY_TOKEN)
    private readonly itemRepo: CatalogItemRepository,
    @Inject(APP_REPOSITORY_TOKEN)
    private readonly appRepo: AppRepository,
    @Inject(ARTIFACT_BLOB_STORAGE_TOKEN)
    private readonly blobStorage: ArtifactBlobStoragePort,
    @Inject(TX_MANAGER_TOKEN)
    private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN)
    private readonly clock: Clock,
  ) {}

  getStatus(): OfficialCatalogStatusView {
    const rawUrl = getEnv().COWORK_OFFICIAL_CATALOG_URL?.trim() || null;
    return {
      configured: Boolean(rawUrl),
      url: rawUrl,
      lastStatus: rawUrl ? this.lastStatus : "disabled",
      lastCheckedAt: this.lastCheckedAt,
      lastError: rawUrl ? this.lastError : null,
      entryCount: rawUrl ? this.entryCount : 0,
    };
  }

  /**
   * 서버 기동 시 비동기로 가볍게 호출하며, 미설정·테스트 환경·네트워크 오류 시에도 절대 예외를 전파하지 않습니다.
   */
  async refreshSilently(): Promise<void> {
    if (
      process.env.NODE_ENV === "test" ||
      process.env.COWORK_DISABLE_SCHEDULER === "1" ||
      !getEnv().COWORK_OFFICIAL_CATALOG_URL?.trim()
    ) {
      return;
    }
    try {
      await this.syncFromOfficialUrl();
    } catch (err) {
      this.logger.warn(
        `공식 카탈로그 초기 구독 중 오류 격리: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * 공식 카탈로그 URL에서 토큰 없이 항목을 가져와 CAS 저장 후 DB에 업서트합니다.
   * 네트워크 I/O와 CAS 디스크 쓰기는 트랜잭션 바깥에서 수행하고, 워크스페이스 자체 항목(sourceOrigin='org')은 덮어쓰지 않습니다.
   */
  async syncFromOfficialUrl(): Promise<OfficialCatalogSyncResultView> {
    const rawUrl = getEnv().COWORK_OFFICIAL_CATALOG_URL?.trim() ?? "";
    const checkedAt = this.clock.now().toISOString();
    this.lastCheckedAt = checkedAt;

    if (!rawUrl) {
      this.lastStatus = "disabled";
      this.lastError = null;
      this.entryCount = 0;
      return {
        status: "disabled",
        url: null,
        importedCount: 0,
        skippedCount: 0,
        warnings: [],
        errorMessage: null,
      };
    }

    const fetched = await this.client.fetchIndex(rawUrl);
    if (fetched.status !== "ok") {
      this.lastStatus = fetched.status;
      this.lastError = fetched.errorMessage;
      return {
        status: fetched.status,
        url: fetched.url,
        importedCount: 0,
        skippedCount: 0,
        warnings: [],
        errorMessage: fetched.errorMessage,
      };
    }

    const warnings: string[] = [];
    const preparedEntries: Array<{
      entry: OfficialCatalogEntry;
      files: SkillFileInput[];
    }> = [];
    let skippedCount = 0;

    for (const entry of fetched.entries) {
      if (entry.contentBody && scanSecretsInText(entry.contentBody).length > 0) {
        skippedCount++;
        warnings.push(`[건너뜀:${entry.slug}] 실물 시크릿 패턴이 감지되어 제외했습니다.`);
        continue;
      }

      if (entry.itemType === "app" && !entry.launchUrl) {
        skippedCount++;
        warnings.push(`[건너뜀:${entry.slug}] 앱 항목에 launchUrl이 없어 제외했습니다.`);
        continue;
      }

      try {
        const preparedFiles = prepareSkillFilePayloads(entry.files, `official.${entry.slug}`);
        const storedFiles: SkillFileInput[] = [];
        for (const file of preparedFiles) {
          const stored = await this.blobStorage.putBlob(file.buffer);
          storedFiles.push({
            relPath: file.relPath,
            content: "",
            contentHash: file.contentHash,
            blobSha256: stored.sha256,
            mimeType: file.mimeType,
            sizeBytes: stored.sizeBytes,
            isBinary: file.isBinary,
            executable: file.executable,
            lineCount: file.lineCount,
          });
        }
        preparedEntries.push({ entry, files: storedFiles });
      } catch (err) {
        skippedCount++;
        warnings.push(
          `[건너뜀:${entry.slug}] ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    let importedCount = 0;
    await this.tx.inWriteTx(async () => {
      const now = this.clock.now();
      for (const { entry, files } of preparedEntries) {
        const slug = entry.slug.trim().toLowerCase();
        const canonicalKey = CatalogItem.buildCanonicalKey(entry.itemType, slug);
        const existing = await this.itemRepo.findByCanonicalKey(canonicalKey);

        // 워크스페이스가 직접 만든 항목은 공식 카탈로그 구독이 덮어쓰지 않는다.
        if (existing && existing.sourceOrigin === "org") {
          skippedCount++;
          warnings.push(`[우선유지:${slug}] 워크스페이스 항목이 우선 적용 중입니다.`);
          continue;
        }

        const tokenEstimate = entry.contentBody?.trim()
          ? Math.max(1, Math.ceil(entry.contentBody.length / 4))
          : null;

        let catalogItem: CatalogItem;
        if (existing) {
          existing.update(
            {
              title: entry.title,
              description: entry.description,
              visibility: "public",
              origin: "synced",
              sourceOrigin: "official",
              version: entry.version,
              iconUrl: entry.iconUrl,
              homepageUrl: entry.homepageUrl,
              tags: entry.tags,
              spec: entry.spec,
              contentBody: entry.contentBody,
              contextTokenEstimate: tokenEstimate,
              status: "verified",
            },
            null,
            now,
          );
          catalogItem = existing;
        } else {
          catalogItem = CatalogItem.create({
            id: crypto.randomUUID(),
            itemType: entry.itemType,
            slug,
            title: entry.title,
            description: entry.description,
            visibility: "public",
            origin: "synced",
            feedSourceId: null,
            sourceOrigin: "official",
            audience: "all",
            autonomy: null,
            tier: null,
            status: entry.itemType === "app" ? "needs-review" : "verified",
            version: entry.version,
            iconUrl: entry.iconUrl,
            homepageUrl: entry.homepageUrl,
            screenshots: [],
            activation: {},
            tags: entry.tags,
            spec: entry.spec,
            contentBody: entry.contentBody,
            contextTokenEstimate: tokenEstimate,
            actorId: null,
            now,
          });
        }

        await this.itemRepo.save(catalogItem);
        if (files.length > 0 || entry.files.length > 0) {
          await this.itemRepo.replaceSkillFiles(catalogItem.id, files, now);
        }

        // 신규 공식 앱은 보안 승인 원칙에 따라 pending_install 상태로 등록해 관리자가 OAuth/Origin을 직접 승인하게 합니다.
        if (entry.itemType === "app" && entry.launchUrl && !existing) {
          const manifest = AppManifest.create({
            catalogItemId: catalogItem.id,
            launchUrl: entry.launchUrl,
            adminUrl: entry.adminUrl ?? null,
            mcpUrl: entry.mcpUrl ?? null,
            authMode: entry.authMode ?? "none",
            capabilities: entry.capabilities ?? ["ui"],
            approvalStatus: "pending_install",
            now,
          });
          await this.appRepo.saveManifest(manifest);
        }
        importedCount++;
      }
    });

    this.lastStatus = "ok";
    this.lastError = null;
    this.entryCount = fetched.entries.length;
    return {
      status: "ok",
      url: fetched.url,
      importedCount,
      skippedCount,
      warnings,
      errorMessage: null,
    };
  }
}
