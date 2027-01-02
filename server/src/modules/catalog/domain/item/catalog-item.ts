import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { OntologyStatus } from "../../../ontology";
import type {
  CatalogAudience,
  CatalogItemType,
  CatalogOrigin,
  CatalogRuntime,
  CatalogSourceOrigin,
  CatalogVisibility,
  PluginCategory,
  SkillAutonomy,
  SkillTier,
} from "../../catalog.facade";
import { inferDefaultRuntime } from "../delivery/context-delivery.policy";
import type { PluginDiagnostic } from "../git-connection/plugin-diagnostic";
import { sha256Hex } from "./skill-governance.policy";

export class CatalogItem {
  private static readonly SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

  readonly id!: string;
  readonly itemType!: CatalogItemType;
  readonly slug!: string;
  readonly canonicalKey!: string;
  readonly title!: string;
  readonly description!: string;
  readonly visibility!: CatalogVisibility;
  readonly origin!: CatalogOrigin;
  readonly feedSourceId!: string | null;
  readonly sourceRepoId!: string | null;
  readonly sourcePath!: string | null;
  readonly sourceCommitSha!: string | null;
  readonly sourceLastSyncedAt!: Date | null;
  readonly sourceDiagnostics!: ReadonlyArray<PluginDiagnostic>;
  readonly sourceOrigin!: CatalogSourceOrigin;
  readonly pluginCategory!: PluginCategory;
  readonly isFeatured!: boolean;
  readonly contextTokenEstimate!: number | null;
  readonly audience!: CatalogAudience;
  readonly runtime!: CatalogRuntime;
  readonly autonomy!: SkillAutonomy | null;
  readonly tier!: SkillTier | null;
  readonly status!: OntologyStatus;
  readonly version!: string;
  readonly iconUrl!: string | null;
  readonly homepageUrl!: string | null;
  readonly screenshots!: readonly string[];
  readonly activation!: Readonly<Record<string, unknown>>;
  readonly tags!: readonly string[];
  readonly spec!: Readonly<Record<string, unknown>>;
  readonly contentBody!: string | null;
  readonly contentHash!: string | null;
  readonly searchText!: string;
  readonly createdBy!: string | null;
  readonly updatedBy!: string | null;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<CatalogItem>) {
    Object.assign(this, {
      ...data,
      screenshots: Object.freeze([...data.screenshots]),
      activation: Object.freeze(structuredClone(data.activation)),
      tags: Object.freeze([...data.tags]),
      spec: Object.freeze(structuredClone(data.spec)),
      sourceDiagnostics: Object.freeze(
        (data.sourceDiagnostics ?? []).map((d) => Object.freeze({ ...d })),
      ),
    });
  }

  static buildCanonicalKey(itemType: CatalogItemType, slug: string): string {
    return `${itemType}.${slug}`;
  }

  static inferDefaultPluginCategory(itemType: CatalogItemType): PluginCategory {
    if (itemType === "app") return "collab";
    if (itemType === "skill" || itemType === "guide" || itemType === "mcp") return "dev";
    return "general";
  }

  static create(params: {
    id: string;
    itemType: CatalogItemType;
    slug: string;
    title: string;
    description: string;
    visibility: CatalogVisibility;
    origin: CatalogOrigin;
    feedSourceId: string | null;
    sourceRepoId?: string | null;
    sourcePath?: string | null;
    sourceCommitSha?: string | null;
    sourceLastSyncedAt?: Date | null;
    sourceDiagnostics?: ReadonlyArray<PluginDiagnostic>;
    sourceOrigin?: CatalogSourceOrigin;
    pluginCategory?: PluginCategory;
    isFeatured?: boolean;
    contextTokenEstimate?: number | null;
    audience: CatalogAudience;
    runtime?: CatalogRuntime;
    autonomy: SkillAutonomy | null;
    tier: SkillTier | null;
    status: OntologyStatus;
    version: string;
    iconUrl: string | null;
    homepageUrl: string | null;
    screenshots: readonly string[];
    activation: Record<string, unknown>;
    tags: readonly string[];
    spec: Record<string, unknown>;
    contentBody: string | null;
    actorId: string | null;
    now: Date;
  }): CatalogItem {
    const normalized = CatalogItem.validateAndNormalizeFields({
      itemType: params.itemType,
      slug: params.slug,
      title: params.title,
      description: params.description,
      tags: params.tags,
      spec: params.spec,
      contentBody: params.contentBody,
    });

    return new CatalogItem({
      ...params,
      sourceRepoId: params.sourceRepoId ?? null,
      sourcePath: params.sourcePath ?? null,
      sourceCommitSha: params.sourceCommitSha ?? null,
      sourceLastSyncedAt: params.sourceLastSyncedAt ?? null,
      sourceDiagnostics: params.sourceDiagnostics ?? [],
      sourceOrigin: params.sourceOrigin ?? "org",
      pluginCategory: params.pluginCategory ?? CatalogItem.inferDefaultPluginCategory(params.itemType),
      isFeatured: params.isFeatured ?? false,
      contextTokenEstimate: params.contextTokenEstimate ?? null,
      runtime: params.runtime ?? inferDefaultRuntime(params.itemType),
      ...normalized,
      createdBy: params.actorId,
      updatedBy: params.actorId,
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<CatalogItem>): CatalogItem {
    return new CatalogItem(row);
  }

  update(
    patch: {
      title?: string;
      description?: string;
      visibility?: CatalogVisibility;
      origin?: CatalogOrigin;
      feedSourceId?: string | null;
      sourceRepoId?: string | null;
      sourcePath?: string | null;
      sourceCommitSha?: string | null;
      sourceLastSyncedAt?: Date | null;
      sourceDiagnostics?: ReadonlyArray<PluginDiagnostic>;
      sourceOrigin?: CatalogSourceOrigin;
      pluginCategory?: PluginCategory;
      isFeatured?: boolean;
      contextTokenEstimate?: number | null;
      audience?: CatalogAudience;
      runtime?: CatalogRuntime;
      autonomy?: SkillAutonomy | null;
      tier?: SkillTier | null;
      status?: OntologyStatus;
      version?: string;
      iconUrl?: string | null;
      homepageUrl?: string | null;
      screenshots?: readonly string[];
      activation?: Record<string, unknown>;
      tags?: readonly string[];
      spec?: Record<string, unknown>;
      contentBody?: string | null;
    },
    actorId: string | null,
    now: Date,
  ): void {
    const nextSpec = patch.spec ?? (this.spec as Record<string, unknown>);
    const nextContentBody = patch.contentBody !== undefined ? patch.contentBody : this.contentBody;
    const normalized = CatalogItem.validateAndNormalizeFields({
      itemType: this.itemType,
      slug: this.slug,
      title: patch.title ?? this.title,
      description: patch.description ?? this.description,
      tags: patch.tags ?? this.tags,
      spec: nextSpec,
      contentBody: nextContentBody,
    });

    this.assign({
      title: normalized.title,
      description: normalized.description,
      visibility: patch.visibility ?? this.visibility,
      origin: patch.origin ?? this.origin,
      feedSourceId: patch.feedSourceId !== undefined ? patch.feedSourceId : this.feedSourceId,
      sourceRepoId: patch.sourceRepoId !== undefined ? patch.sourceRepoId : this.sourceRepoId,
      sourcePath: patch.sourcePath !== undefined ? patch.sourcePath : this.sourcePath,
      sourceCommitSha:
        patch.sourceCommitSha !== undefined ? patch.sourceCommitSha : this.sourceCommitSha,
      sourceLastSyncedAt:
        patch.sourceLastSyncedAt !== undefined
          ? patch.sourceLastSyncedAt
          : this.sourceLastSyncedAt,
      sourceDiagnostics:
        patch.sourceDiagnostics !== undefined
          ? Object.freeze(patch.sourceDiagnostics.map((d) => Object.freeze({ ...d })))
          : this.sourceDiagnostics,
      sourceOrigin: patch.sourceOrigin ?? this.sourceOrigin,
      pluginCategory: patch.pluginCategory ?? this.pluginCategory,
      isFeatured: patch.isFeatured ?? this.isFeatured,
      contextTokenEstimate:
        patch.contextTokenEstimate !== undefined
          ? patch.contextTokenEstimate
          : this.contextTokenEstimate,
      audience: patch.audience ?? this.audience,
      runtime: patch.runtime ?? this.runtime,
      autonomy: patch.autonomy !== undefined ? patch.autonomy : this.autonomy,
      tier: patch.tier !== undefined ? patch.tier : this.tier,
      status: patch.status ?? this.status,
      version: patch.version ?? this.version,
      iconUrl: patch.iconUrl !== undefined ? patch.iconUrl : this.iconUrl,
      homepageUrl: patch.homepageUrl !== undefined ? patch.homepageUrl : this.homepageUrl,
      screenshots: patch.screenshots ? Object.freeze([...patch.screenshots]) : this.screenshots,
      activation: patch.activation
        ? Object.freeze(structuredClone(patch.activation))
        : this.activation,
      tags: normalized.tags,
      spec: Object.freeze(structuredClone(nextSpec)),
      contentBody: nextContentBody,
      contentHash: normalized.contentHash,
      searchText: normalized.searchText,
      updatedBy: actorId,
      updatedAt: now,
    });
  }

  /**
   * Git 저장소·외부 피드 미러로 관리되는 항목인지 판별합니다.
   * Git 연결 항목은 저장소가 단일 편집 원본이므로 서버 직접 덮어쓰기·롤백을 차단합니다.
   */
  isGitManaged(): boolean {
    return this.origin !== "local" || this.sourceRepoId !== null || this.feedSourceId !== null;
  }

  softDelete(actorId: string | null, now: Date): void {
    this.assign({
      updatedBy: actorId,
      updatedAt: now,
      deletedAt: now,
    });
  }

  private assign(patch: Partial<EntityData<CatalogItem>>): void {
    Object.assign(this, patch);
  }

  private static buildSearchText(input: {
    canonicalKey: string;
    slug: string;
    title: string;
    description: string;
    tags: readonly string[];
  }): string {
    return [input.canonicalKey, input.slug, input.title, input.description, ...input.tags]
      .join(" ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 4000);
  }

  private static validateAndNormalizeFields(params: {
    itemType: CatalogItemType;
    slug: string;
    title: string;
    description: string;
    tags: readonly string[];
    spec: Readonly<Record<string, unknown>>;
    contentBody: string | null;
  }): {
    slug: string;
    canonicalKey: string;
    title: string;
    description: string;
    tags: readonly string[];
    contentHash: string;
    searchText: string;
  } {
    const slug = params.slug.trim().toLowerCase();
    const title = params.title.trim();
    const description = params.description.trim();

    if (!CatalogItem.SLUG_REGEX.test(slug) || slug.length < 2 || slug.length > 64) {
      throw new DomainRuleViolation("카탈로그 항목 slug 형식이 올바르지 않습니다.", [
        { field: "slug", message: "2~64자의 소문자 영숫자와 하이픈(-)만 허용됩니다." },
      ]);
    }
    if (!title) {
      throw new DomainRuleViolation("제목은 비어 있을 수 없습니다.", [
        { field: "title", message: "제목을 입력하세요." },
      ]);
    }
    if (!description) {
      throw new DomainRuleViolation("설명은 비어 있을 수 없습니다.", [
        { field: "description", message: "설명을 입력하세요." },
      ]);
    }

    const tags = Object.freeze([
      ...new Set(params.tags.map((t) => t.trim().toLowerCase()).filter(Boolean)),
    ]);
    const canonicalKey = CatalogItem.buildCanonicalKey(params.itemType, slug);
    const contentHash =
      params.contentBody !== null
        ? sha256Hex(params.contentBody)
        : sha256Hex(JSON.stringify(params.spec));

    return {
      slug,
      canonicalKey,
      title,
      description,
      tags,
      contentHash,
      searchText: CatalogItem.buildSearchText({ canonicalKey, slug, title, description, tags }),
    };
  }
}
