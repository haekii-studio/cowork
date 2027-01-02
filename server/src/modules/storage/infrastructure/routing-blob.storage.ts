import crypto from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { getEnv } from "../../../shared/config/env";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import { decryptSecret } from "../../../shared/security/secret-box";
import type { BlobStoragePort } from "../domain/blob-storage.port";
import type { StorageDriver } from "../domain/storage-blob";
import {
  STORAGE_SETTINGS_REPOSITORY_TOKEN,
  type StorageSettingsRepository,
} from "../domain/storage-settings.repository";
import type { StoredBlob } from "../storage.facade";
import { LocalCasBlobStorage } from "./local-cas-blob.storage";
import { S3SigV4Client, type S3ClientConfig } from "./s3-sigv4-client";

/**
 * DB에 저장된 워크스페이스 스토리지 설정에 따라 로컬 CAS와 S3/R2 원격 스토리지를 동적으로 라우팅합니다.
 * 기존 로컬 블롭과의 하위 호환성을 위해 원격에 없는 해시는 로컬 CAS로 폴백 조회합니다.
 */
@Injectable()
export class RoutingBlobStorage implements BlobStoragePort {
  private static readonly SHA256_REGEX = /^[0-9a-f]{64}$/;
  private static readonly CACHE_TTL_MS = 5_000;
  private static readonly IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";

  private readonly logger = new Logger(RoutingBlobStorage.name);
  private cachedState: ActiveBackendState | null = null;
  private expiresAtMs = 0;

  constructor(
    @Inject(LocalCasBlobStorage) private readonly localCas: LocalCasBlobStorage,
    @Inject(S3SigV4Client) private readonly s3Client: S3SigV4Client,
    @Inject(STORAGE_SETTINGS_REPOSITORY_TOKEN)
    private readonly settingsRepo: StorageSettingsRepository,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
  ) {}

  invalidateCache(): void {
    this.cachedState = null;
    this.expiresAtMs = 0;
  }

  async putBlob(buffer: Buffer): Promise<StoredBlob> {
    const backend = await this.resolveActiveBackend();
    if (backend.kind === "local") {
      const stored = await this.localCas.putBlob(buffer);
      return { ...stored, storageDriver: "local_cas" };
    }

    const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
    const objectKey = RoutingBlobStorage.buildObjectKey(sha256);

    const exists = await this.s3Client.headObject(backend.config, objectKey);
    if (!exists) {
      await this.s3Client.putObject(backend.config, objectKey, buffer, {
        contentType: "application/octet-stream",
        cacheControl: RoutingBlobStorage.IMMUTABLE_CACHE_CONTROL,
      });
    }

    return {
      sha256,
      sizeBytes: buffer.length,
      storageDriver: backend.persistedDriver,
    };
  }

  async getBlob(sha256: string): Promise<Buffer | null> {
    const normalized = sha256.trim().toLowerCase();
    if (!RoutingBlobStorage.SHA256_REGEX.test(normalized)) {
      return null;
    }

    const backend = await this.resolveActiveBackend();
    if (backend.kind === "local") {
      return this.localCas.getBlob(normalized);
    }

    const remote = await this.s3Client.getObject(
      backend.config,
      RoutingBlobStorage.buildObjectKey(normalized),
    );
    if (remote !== null) {
      return remote;
    }
    // 원격 전환 이전에 로컬 볼륨에 기록된 블롭을 계속 읽을 수 있도록 폴백합니다.
    return this.localCas.getBlob(normalized);
  }

  async hasBlob(sha256: string): Promise<boolean> {
    const normalized = sha256.trim().toLowerCase();
    if (!RoutingBlobStorage.SHA256_REGEX.test(normalized)) {
      return false;
    }

    const backend = await this.resolveActiveBackend();
    if (backend.kind === "local") {
      return this.localCas.hasBlob(normalized);
    }

    const existsRemotely = await this.s3Client.headObject(
      backend.config,
      RoutingBlobStorage.buildObjectKey(normalized),
    );
    if (existsRemotely) {
      return true;
    }
    return this.localCas.hasBlob(normalized);
  }

  private async resolveActiveBackend(): Promise<ActiveBackendState> {
    const nowMs = Date.now();
    if (this.cachedState && nowMs < this.expiresAtMs) {
      return this.cachedState;
    }

    const settings = await this.tx.inReadTx(() => this.settingsRepo.findSingleton());
    let nextState: ActiveBackendState = { kind: "local" };

    if (
      settings &&
      settings.driver !== "local_cas" &&
      settings.bucket.trim() &&
      settings.endpoint.trim() &&
      settings.accessKeyId.trim() &&
      settings.secretAccessKeyEncrypted
    ) {
      try {
        const env = getEnv();
        const masterSecret = env.FELLOW_SECRET_KEY ?? env.SESSION_SECRET;
        const secretAccessKey = decryptSecret(settings.secretAccessKeyEncrypted, masterSecret);
        // DB CHECK 제약('local_cas' | 's3' | 'r2')에 맞추어 custom(S3 호환)은 's3'로 기록합니다.
        const persistedDriver: StorageDriver = settings.driver === "r2" ? "r2" : "s3";
        nextState = {
          kind: "remote",
          persistedDriver,
          config: {
            driver: settings.driver,
            bucket: settings.bucket.trim(),
            region: settings.region.trim() || "auto",
            endpoint: settings.endpoint.trim(),
            accessKeyId: settings.accessKeyId.trim(),
            secretAccessKey,
            pathStyle: settings.driver === "r2" ? true : settings.pathStyle,
          },
        };
      } catch (err) {
        this.logger.warn(
          `원격 스토리지 시크릿 복호화에 실패해 로컬 CAS로 폴백합니다: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    this.cachedState = nextState;
    this.expiresAtMs = nowMs + RoutingBlobStorage.CACHE_TTL_MS;
    return nextState;
  }

  private static buildObjectKey(sha256: string): string {
    return `sha256/${sha256.slice(0, 2)}/${sha256.slice(2, 4)}/${sha256}`;
  }
}

type ActiveBackendState =
  | { kind: "local" }
  | { kind: "remote"; persistedDriver: StorageDriver; config: S3ClientConfig };
