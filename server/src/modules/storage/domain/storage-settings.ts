import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../shared/domain/entity-data";

export class WorkspaceStorageSettings {
  static readonly SINGLETON_ID = 1;

  readonly id!: number;
  readonly driver!: StorageDriver;
  readonly bucket!: string;
  readonly region!: string;
  readonly endpoint!: string;
  readonly accessKeyId!: string;
  readonly secretAccessKeyEncrypted!: string | null;
  readonly publicCdnUrl!: string;
  readonly pathStyle!: boolean;
  readonly updatedByUserId!: string | null;
  readonly updatedAt!: Date;

  private constructor(data: EntityData<WorkspaceStorageSettings>) {
    Object.assign(this, data);
  }

  static createDefault(now: Date): WorkspaceStorageSettings {
    return new WorkspaceStorageSettings({
      id: WorkspaceStorageSettings.SINGLETON_ID,
      driver: "local_cas",
      bucket: "",
      region: "auto",
      endpoint: "",
      accessKeyId: "",
      secretAccessKeyEncrypted: null,
      publicCdnUrl: "",
      pathStyle: false,
      updatedByUserId: null,
      updatedAt: now,
    });
  }

  static reconstitute(data: EntityData<WorkspaceStorageSettings>): WorkspaceStorageSettings {
    return new WorkspaceStorageSettings({
      ...data,
      bucket: data.bucket ?? "",
      region: data.region || "auto",
      endpoint: data.endpoint ?? "",
      accessKeyId: data.accessKeyId ?? "",
      secretAccessKeyEncrypted: data.secretAccessKeyEncrypted ?? null,
      publicCdnUrl: data.publicCdnUrl ?? "",
      pathStyle: Boolean(data.pathStyle),
    });
  }

  update(patch: StorageSettingsPatch, actorUserId: string, now: Date): void {
    const endpoint = patch.endpoint !== undefined ? patch.endpoint.trim() : this.endpoint;
    const publicCdnUrl =
      patch.publicCdnUrl !== undefined ? patch.publicCdnUrl.trim() : this.publicCdnUrl;

    if (endpoint && !/^https?:\/\/\S+$/i.test(endpoint)) {
      throw new DomainRuleViolation("엔드포인트 URL은 http:// 또는 https:// 형식이어야 합니다.", [
        { field: "endpoint", message: "올바른 엔드포인트 URL을 입력하세요." },
      ]);
    }
    if (publicCdnUrl && !/^https?:\/\/\S+$/i.test(publicCdnUrl)) {
      throw new DomainRuleViolation("CDN 주소는 http:// 또는 https:// 형식이어야 합니다.", [
        { field: "publicCdnUrl", message: "올바른 CDN URL을 입력하세요." },
      ]);
    }

    this.assign({
      driver: patch.driver ?? this.driver,
      bucket: patch.bucket !== undefined ? patch.bucket.trim() : this.bucket,
      region: patch.region !== undefined ? patch.region.trim() || "auto" : this.region,
      endpoint,
      accessKeyId:
        patch.accessKeyId !== undefined ? patch.accessKeyId.trim() : this.accessKeyId,
      secretAccessKeyEncrypted:
        patch.secretAccessKeyEncrypted !== undefined
          ? patch.secretAccessKeyEncrypted
          : this.secretAccessKeyEncrypted,
      publicCdnUrl,
      pathStyle: patch.pathStyle !== undefined ? patch.pathStyle : this.pathStyle,
      updatedByUserId: actorUserId,
      updatedAt: now,
    });
  }

  private assign(patch: Partial<EntityData<WorkspaceStorageSettings>>): void {
    Object.assign(this, patch);
  }
}

export type StorageDriver = "local_cas" | "s3" | "r2" | "custom";

export interface StorageSettingsPatch {
  driver?: StorageDriver;
  bucket?: string;
  region?: string;
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKeyEncrypted?: string | null;
  publicCdnUrl?: string;
  pathStyle?: boolean;
}
