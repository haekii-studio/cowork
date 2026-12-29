import fs from "node:fs/promises";
import path from "node:path";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { decryptSecret, encryptSecret } from "../../../../shared/security/secret-box";
import type { AuthPrincipal } from "../../../identity";
import { BLOB_STORAGE_TOKEN, type BlobStoragePort } from "../../domain/blob-storage.port";
import { WorkspaceStorageSettings } from "../../domain/storage-settings";
import {
  STORAGE_SETTINGS_REPOSITORY_TOKEN,
  type StorageSettingsRepository,
} from "../../domain/storage-settings.repository";
import { S3SigV4Client } from "../../infrastructure/s3-sigv4-client";
import type {
  TestStorageConnectionRequest,
  UpdateStorageSettingsRequest,
} from "./storage-settings.requests";
import type { TestStorageResultView, WorkspaceStorageView } from "./storage-settings.views";

@Injectable()
export class StorageSettingsService {
  constructor(
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(STORAGE_SETTINGS_REPOSITORY_TOKEN)
    private readonly repo: StorageSettingsRepository,
    @Inject(S3SigV4Client) private readonly s3Client: S3SigV4Client,
    @Optional() @Inject(BLOB_STORAGE_TOKEN) private readonly blobStorage?: BlobStoragePort,
  ) {}

  async getSettings(): Promise<WorkspaceStorageView> {
    const now = this.clock.now();
    const existing = await this.tx.inReadTx(() => this.repo.findSingleton());
    return StorageSettingsService.toView(existing ?? WorkspaceStorageSettings.createDefault(now));
  }

  async updateSettings(
    principal: AuthPrincipal,
    body: UpdateStorageSettingsRequest,
  ): Promise<WorkspaceStorageView> {
    const now = this.clock.now();
    const masterSecret = StorageSettingsService.masterSecret();

    let nextSecretEncrypted: string | null | undefined = undefined;
    if (body.secretAccessKey === null) {
      nextSecretEncrypted = null;
    } else if (typeof body.secretAccessKey === "string" && body.secretAccessKey.length > 0) {
      nextSecretEncrypted = encryptSecret(body.secretAccessKey, masterSecret);
    }

    const updated = await this.tx.inWriteTx(async () => {
      const existing =
        (await this.repo.findSingleton()) ?? WorkspaceStorageSettings.createDefault(now);
      existing.update(
        {
          driver: body.driver,
          bucket: body.bucket,
          region: body.region,
          endpoint: body.endpoint,
          accessKeyId: body.accessKeyId,
          secretAccessKeyEncrypted: nextSecretEncrypted,
          publicCdnUrl: body.publicCdnUrl,
          pathStyle: body.pathStyle,
        },
        principal.userId,
        now,
      );
      await this.repo.save(existing);
      return existing;
    });

    this.blobStorage?.invalidateCache?.();
    return StorageSettingsService.toView(updated);
  }

  /**
   * DB 트랜잭션 바깥에서 로컬 디스크 쓰기 권한 또는 S3/R2 서명 쓰기·읽기·삭제 권한을 점검합니다.
   */
  async testConnection(body: TestStorageConnectionRequest): Promise<TestStorageResultView> {
    const saved = await this.tx.inReadTx(() => this.repo.findSingleton());
    const driver = body.driver ?? saved?.driver ?? "local_cas";
    const bucket = (body.bucket ?? saved?.bucket ?? "").trim();
    const region = (body.region ?? saved?.region ?? "auto").trim() || "auto";
    const endpoint = (body.endpoint ?? saved?.endpoint ?? "").trim();
    const accessKeyId = (body.accessKeyId ?? saved?.accessKeyId ?? "").trim();
    const pathStyle = body.pathStyle ?? saved?.pathStyle ?? (driver === "r2" || driver === "custom");

    if (driver === "local_cas") {
      try {
        const rootDir = path.resolve(getEnv().COWORK_BLOB_DIR);
        await fs.mkdir(rootDir, { recursive: true });
        const probeFile = path.join(rootDir, `.probe-${process.pid}-${this.clock.now().getTime()}`);
        await fs.writeFile(probeFile, "ok", "utf8");
        await fs.unlink(probeFile);
        return { ok: true, message: "로컬 CAS 스토리지 쓰기 권한을 확인했어요." };
      } catch {
        return { ok: false, message: "로컬 블롭 디렉터리에 쓸 수 없어요." };
      }
    }

    if (!bucket || !endpoint || !accessKeyId) {
      return {
        ok: false,
        message: "버킷 이름, 엔드포인트 URL, Access Key ID를 먼저 입력해 주세요.",
      };
    }

    let secretAccessKey = "";
    if (typeof body.secretAccessKey === "string" && body.secretAccessKey.length > 0) {
      secretAccessKey = body.secretAccessKey;
    } else if (saved?.secretAccessKeyEncrypted) {
      try {
        secretAccessKey = decryptSecret(
          saved.secretAccessKeyEncrypted,
          StorageSettingsService.masterSecret(),
        );
      } catch {
        return {
          ok: false,
          message: "저장된 Secret Access Key를 복호화할 수 없어요. 다시 입력해 주세요.",
        };
      }
    }

    if (!secretAccessKey) {
      return {
        ok: false,
        message: "Secret Access Key를 입력하거나 먼저 저장해 주세요.",
      };
    }

    const probeKey = `.cowork-healthcheck/probe-${process.pid}-${this.clock.now().getTime()}.txt`;
    return this.s3Client.probeReadWrite(
      {
        driver,
        bucket,
        region,
        endpoint,
        accessKeyId,
        secretAccessKey,
        pathStyle: driver === "r2" ? true : pathStyle,
      },
      probeKey,
    );
  }

  private static masterSecret(): string {
    const env = getEnv();
    return env.COWORK_SECRET_KEY ?? env.SESSION_SECRET;
  }

  private static toView(settings: WorkspaceStorageSettings): WorkspaceStorageView {
    return {
      driver: settings.driver,
      bucket: settings.bucket,
      region: settings.region,
      endpoint: settings.endpoint,
      accessKeyId: settings.accessKeyId,
      hasSecretKey: settings.secretAccessKeyEncrypted !== null,
      publicCdnUrl: settings.publicCdnUrl,
      pathStyle: settings.pathStyle,
      updatedAt: settings.updatedAt.toISOString(),
    };
  }
}
