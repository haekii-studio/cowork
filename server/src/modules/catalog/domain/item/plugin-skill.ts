import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import type { CatalogRuntime } from "../../catalog.facade";
import { SkillEligibilityPolicy } from "./skill-eligibility.policy";
import { sha256Hex } from "./skill-governance.policy";
import { TokenEstimatePolicy } from "./token-estimate.policy";

/**
 * 단일 패키지 플러그인에 포함된 스킬 폴더 메타와 SKILL.md 본문·토큰 추정치를 관리하는 도메인 모델입니다.
 */
export class PluginSkill {
  private static readonly SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

  readonly id!: string;
  readonly pluginItemId!: string;
  readonly slug!: string;
  readonly title!: string;
  readonly description!: string;
  readonly runtime!: CatalogRuntime;
  readonly requires!: string[];
  readonly deliveryHint!: DeliveryHint;
  readonly contentBody!: string;
  readonly contentHash!: string;
  readonly descriptionTokenEstimate!: number;
  readonly bodyTokenEstimate!: number;
  readonly sortOrder!: number;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;

  private constructor(data: EntityData<PluginSkill>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    pluginItemId: string;
    slug: string;
    title: string;
    description?: string;
    runtime?: CatalogRuntime;
    requires?: ReadonlyArray<string>;
    deliveryHint?: DeliveryHint;
    contentBody?: string;
    sortOrder?: number;
    now: Date;
  }): PluginSkill {
    const slug = params.slug.trim().toLowerCase();
    const title = params.title.trim();
    const description = (params.description ?? "").trim();
    const contentBody = (params.contentBody ?? "").replace(/\r\n/g, "\n");
    const runtime = params.runtime ?? "universal";
    const requires =
      params.requires !== undefined
        ? SkillEligibilityPolicy.normalizeRequires(params.requires)
        : SkillEligibilityPolicy.parseRequiresFromFrontmatter(contentBody, runtime, slug);

    PluginSkill.assertValidSlugAndTitle(slug, title);

    return new PluginSkill({
      id: params.id,
      pluginItemId: params.pluginItemId,
      slug,
      title,
      description,
      runtime,
      requires,
      deliveryHint: params.deliveryHint ?? "skill",
      contentBody,
      contentHash: sha256Hex(contentBody),
      descriptionTokenEstimate: TokenEstimatePolicy.estimateSkillDescription({
        slug,
        title,
        description,
      }),
      bodyTokenEstimate: TokenEstimatePolicy.estimateText(contentBody),
      sortOrder: params.sortOrder ?? 0,
      createdAt: params.now,
      updatedAt: params.now,
    });
  }

  static reconstitute(data: EntityData<PluginSkill>): PluginSkill {
    const requires =
      data.requires && data.requires.length > 0
        ? SkillEligibilityPolicy.normalizeRequires(data.requires)
        : SkillEligibilityPolicy.parseRequiresFromFrontmatter(
            data.contentBody,
            data.runtime,
            data.slug,
          );
    return new PluginSkill({
      ...data,
      requires,
    });
  }

  update(
    patch: {
      title?: string;
      description?: string;
      runtime?: CatalogRuntime;
      requires?: ReadonlyArray<string>;
      deliveryHint?: DeliveryHint;
      contentBody?: string;
      sortOrder?: number;
    },
    now: Date,
  ): void {
    const nextTitle = (patch.title ?? this.title).trim();
    const nextDescription = (patch.description ?? this.description).trim();
    const nextRuntime = patch.runtime ?? this.runtime;
    const nextContentBody =
      patch.contentBody !== undefined ? patch.contentBody.replace(/\r\n/g, "\n") : this.contentBody;
    const nextRequires =
      patch.requires !== undefined
        ? SkillEligibilityPolicy.normalizeRequires(patch.requires)
        : patch.contentBody !== undefined || patch.runtime !== undefined
          ? SkillEligibilityPolicy.parseRequiresFromFrontmatter(
              nextContentBody,
              nextRuntime,
              this.slug,
            )
          : SkillEligibilityPolicy.normalizeRequires(this.requires);

    PluginSkill.assertValidSlugAndTitle(this.slug, nextTitle);

    this.assign({
      title: nextTitle,
      description: nextDescription,
      runtime: nextRuntime,
      requires: nextRequires,
      deliveryHint: patch.deliveryHint ?? this.deliveryHint,
      contentBody: nextContentBody,
      contentHash: sha256Hex(nextContentBody),
      descriptionTokenEstimate: TokenEstimatePolicy.estimateSkillDescription({
        slug: this.slug,
        title: nextTitle,
        description: nextDescription,
      }),
      bodyTokenEstimate: TokenEstimatePolicy.estimateText(nextContentBody),
      sortOrder: patch.sortOrder ?? this.sortOrder,
      updatedAt: now,
    });
  }

  private assign(patch: Partial<EntityData<PluginSkill>>): void {
    Object.assign(this, patch);
  }

  private static assertValidSlugAndTitle(slug: string, title: string): void {
    if (!PluginSkill.SLUG_REGEX.test(slug) || slug.length < 2 || slug.length > 64) {
      throw new DomainRuleViolation("플러그인 스킬 slug 형식이 올바르지 않습니다.", [
        { field: "slug", message: "2~64자의 소문자 영숫자와 하이픈(-)만 허용됩니다." },
      ]);
    }
    if (!title) {
      throw new DomainRuleViolation("스킬 제목은 비어 있을 수 없습니다.", [
        { field: "title", message: "제목을 입력하세요." },
      ]);
    }
  }
}

export type DeliveryHint = "skill" | "agents_routed";

export interface PluginSkillFile {
  id: string;
  pluginSkillId: string;
  relPath: string;
  content: string;
  contentHash: string;
  blobSha256: string | null;
  mimeType: string;
  sizeBytes: number;
  isBinary: boolean;
  executable: boolean;
  lineCount: number;
  updatedAt: Date;
}
