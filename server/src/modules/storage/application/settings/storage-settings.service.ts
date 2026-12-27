import fs from "node:fs/promises";
import path from "node:path";
import { Inject, Injectable } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { encryptSecret } from "../../../../shared/security/secret-box";
import {
  assertPublicHttpTarget,
  parseAndValidatePublicUrl,
  SsrfGuardError,
} from "../../../../shared/security/ssrf-guard";
import type { AuthPrincipal } from "../../../identity";
import { WorkspaceStorageSettings } from "../../domain/storage-settings";
import {
  STORAGE_SETTINGS_REPOSITORY_TOKEN,
  type StorageSettingsRepository,
} from "../../domain/storage-settings.repository";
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

    return StorageSettingsService.toView(updated);
  }

  /**
   * DB 트랜잭션 바깥에서 로컬 디스크 쓰기 권한 또는 외부 엔드포인트 도달 가능성을 점검합니다.
   */
  async testConnection(body: TestStorageConnectionRequest): Promise<TestStorageResultView> {
    const saved = await this.tx.inReadTx(() => this.repo.findSingleton());
    const driver = body.driver ?? saved?.driver ?? "local_cas";
    const bucket = (body.bucket ?? saved?.bucket ?? "").trim();
    const endpoint = (body.endpoint ?? saved?.endpoint ?? "").trim();
    const accessKeyId = (body.accessKeyId ?? saved?.accessKeyId ?? "").trim();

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

    let targetUrl: URL;
    if (driver === "custom") {
      try {
        targetUrl = new URL(endpoint);
      } catch {
        return { ok: false, message: "유효한 HTTP(S) 엔드포인트 URL인지 확인해 주세요." };
      }
      if (targetUrl.protocol !== "http:" && targetUrl.protocol !== "https:") {
        return { ok: false, message: "HTTP 또는 HTTPS 프로토콜만 허용됩니다." };
      }
      const host = targetUrl.hostname.toLowerCase().replace(/^\[|\]$/g, "");
      if (
        host === "169.254.169.254" ||
        host === "metadata.google.internal" ||
        host === "metadata" ||
        host.startsWith("169.254.")
      ) {
        return { ok: false, message: "클라우드 메타데이터 주소는 허용되지 않습니다." };
      }
    } else {
      try {
        targetUrl = parseAndValidatePublicUrl(endpoint);
        await assertPublicHttpTarget(targetUrl);
      } catch (err) {
        if (err instanceof SsrfGuardError) {
          return { ok: false, message: err.message };
        }
        return { ok: false, message: "유효한 엔드포인트 URL인지 확인해 주세요." };
      }
    }

    try {
      const response = await fetch(targetUrl, {
        method: "HEAD",
        redirect: "manual",
        signal: AbortSignal.timeout(5000),
      });
      if (response.status >= 500) {
        return {
          ok: false,
          message: `엔드포인트가 오류 상태(${response.status})를 반환했어요.`,
        };
      }
      return {
        ok: true,
        message: `엔드포인트 연결을 확인했어요 (HTTP ${response.status}).`,
      };
    } catch {
      return {
        ok: false,
        message: "엔드포인트에 연결하지 못했어요. 주소와 네트워크 상태를 확인해 주세요.",
      };
    }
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
