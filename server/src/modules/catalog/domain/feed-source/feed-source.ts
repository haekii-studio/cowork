import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { CatalogVisibility } from "../../catalog.facade";

export class FeedSource {
  private static readonly SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  private static readonly REPO_URL_REGEX = /^(https:\/\/|ssh:\/\/|git@).+/;

  readonly id!: string;
  readonly slug!: string;
  readonly name!: string;
  readonly repoUrl!: string;
  readonly gitRef!: string;
  readonly paths!: readonly string[];
  readonly productEntityKey!: string | null;
  readonly visibility!: CatalogVisibility;
  readonly enabled!: boolean;
  readonly lastSyncedCommit!: string | null;
  readonly lastSyncedAt!: Date | null;
  readonly lastSyncStatus!: SyncStatus;
  readonly lastSyncError!: string | null;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<FeedSource>) {
    Object.assign(this, {
      ...data,
      paths: Object.freeze([...data.paths]),
    });
  }

  static create(params: {
    id: string;
    slug: string;
    name: string;
    repoUrl: string;
    gitRef: string;
    paths: readonly string[];
    productEntityKey: string | null;
    visibility: CatalogVisibility;
    enabled: boolean;
    now: Date;
  }): FeedSource {
    const slug = params.slug.trim().toLowerCase();
    const name = params.name.trim();
    const repoUrl = params.repoUrl.trim();
    const gitRef = params.gitRef.trim() || "main";
    const paths = [
      ...new Set(params.paths.map((p) => p.trim().replace(/^\/+|\/+$/g, "")).filter(Boolean)),
    ];

    if (!FeedSource.SLUG_REGEX.test(slug) || slug.length < 2 || slug.length > 64) {
      throw new DomainRuleViolation("피드 소스 slug 형식이 올바르지 않습니다.", [
        { field: "slug", message: "2~64자 소문자 영숫자와 하이픈(-)을 사용하세요." },
      ]);
    }
    if (!name) {
      throw new DomainRuleViolation("피드 소스 이름이 필요합니다.");
    }
    if (!FeedSource.REPO_URL_REGEX.test(repoUrl)) {
      throw new DomainRuleViolation("저장소 URL은 https://, ssh://, git@ 형식이어야 합니다.", [
        { field: "repoUrl", message: "유효한 Git 저장소 주소를 입력하세요." },
      ]);
    }
    if (paths.length === 0) {
      throw new DomainRuleViolation("수집 대상 경로(paths)가 최소 1개 필요합니다.", [
        { field: "paths", message: "예: ['skills']" },
      ]);
    }

    return new FeedSource({
      id: params.id,
      slug,
      name,
      repoUrl,
      gitRef,
      paths,
      productEntityKey: params.productEntityKey,
      visibility: params.visibility,
      enabled: params.enabled,
      lastSyncedCommit: null,
      lastSyncedAt: null,
      lastSyncStatus: "idle",
      lastSyncError: null,
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<FeedSource>): FeedSource {
    return new FeedSource(row);
  }

  markSyncSuccess(commitSha: string, now: Date): void {
    this.assign({
      lastSyncedCommit: commitSha,
      lastSyncedAt: now,
      lastSyncStatus: "success",
      lastSyncError: null,
      updatedAt: now,
    });
  }

  markSyncFailed(errorMessage: string, now: Date): void {
    this.assign({
      lastSyncStatus: "failed",
      lastSyncError: errorMessage.slice(0, 1000),
      updatedAt: now,
    });
  }

  setEnabled(enabled: boolean, now: Date): void {
    this.assign({
      enabled,
      updatedAt: now,
    });
  }

  softDelete(now: Date): void {
    this.assign({
      enabled: false,
      deletedAt: now,
      updatedAt: now,
    });
  }

  private assign(patch: Partial<EntityData<FeedSource>>): void {
    Object.assign(this, patch);
  }
}

export type SyncStatus = "idle" | "syncing" | "success" | "failed";
