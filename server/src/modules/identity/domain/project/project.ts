import crypto from "node:crypto";
import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";
import { generatePublicId, isPublicId } from "../../../../shared/domain/public-id";
import type { ProjectVisibility } from "../../identity.facade";

export class Project {
  private static readonly SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  private static readonly REPO_SLUG_REGEX = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;
  private static readonly PRODUCT_KEY_REGEX = /^product\.[a-z0-9-]+$/;

  readonly id!: string;
  readonly publicId!: string;
  readonly slug!: string;
  readonly name!: string;
  readonly repoSlug!: string | null;
  readonly ontologyProductKey!: string | null;
  readonly markerToken!: string;
  readonly visibility!: ProjectVisibility;
  readonly isActive!: boolean;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<Project>) {
    Object.assign(this, data);
  }

  static generateMarkerToken(): string {
    return `proj_mk_${crypto.randomBytes(18).toString("base64url")}`;
  }

  static create(params: {
    id: string;
    publicId?: string;
    slug: string;
    name: string;
    repoSlug: string | null;
    ontologyProductKey: string | null;
    visibility: ProjectVisibility;
    now: Date;
    markerToken?: string;
  }): Project {
    const normalized = {
      slug: params.slug.trim().toLowerCase(),
      name: params.name.trim(),
      repoSlug: params.repoSlug?.trim() || null,
      ontologyProductKey: params.ontologyProductKey?.trim() || null,
    };
    Project.validateFields(normalized);
    const publicId = params.publicId ?? generatePublicId();
    if (!isPublicId(publicId)) {
      throw new DomainRuleViolation("공개 식별자(publicId)는 12자리 영숫자여야 합니다.");
    }
    return new Project({
      id: params.id,
      publicId,
      ...normalized,
      markerToken: params.markerToken ?? Project.generateMarkerToken(),
      visibility: params.visibility,
      isActive: true,
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<Project>): Project {
    return new Project(row);
  }

  matchesMarkerToken(candidate: string): boolean {
    const expected = Buffer.from(this.markerToken, "utf8");
    const actual = Buffer.from(candidate, "utf8");
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  }

  update(
    patch: {
      name?: string;
      repoSlug?: string | null;
      ontologyProductKey?: string | null;
      visibility?: ProjectVisibility;
      isActive?: boolean;
    },
    now: Date,
  ): void {
    const next = {
      slug: this.slug,
      name: (patch.name ?? this.name).trim(),
      repoSlug: patch.repoSlug !== undefined ? patch.repoSlug?.trim() || null : this.repoSlug,
      ontologyProductKey:
        patch.ontologyProductKey !== undefined
          ? patch.ontologyProductKey?.trim() || null
          : this.ontologyProductKey,
    };
    Project.validateFields(next);
    this.assign({
      name: next.name,
      repoSlug: next.repoSlug,
      ontologyProductKey: next.ontologyProductKey,
      visibility: patch.visibility ?? this.visibility,
      isActive: patch.isActive ?? this.isActive,
      updatedAt: now,
    });
  }

  rotateMarkerToken(now: Date): void {
    this.assign({ markerToken: Project.generateMarkerToken(), updatedAt: now });
  }

  softDelete(now: Date): void {
    this.assign({ isActive: false, deletedAt: now, updatedAt: now });
  }

  private assign(patch: Partial<EntityData<Project>>): void {
    Object.assign(this, patch);
  }

  private static validateFields(params: {
    slug: string;
    name: string;
    repoSlug: string | null;
    ontologyProductKey: string | null;
  }): void {
    if (
      !Project.SLUG_REGEX.test(params.slug) ||
      params.slug.length < 2 ||
      params.slug.length > 64
    ) {
      throw new DomainRuleViolation("프로젝트 슬러그 형식이 올바르지 않습니다.", [
        { field: "slug", message: "2~64자의 소문자 영숫자와 하이픈(-)만 사용할 수 있습니다." },
      ]);
    }
    if (!params.name || params.name.length > 120) {
      throw new DomainRuleViolation("프로젝트 이름은 1~120자여야 합니다.", [
        { field: "name", message: "프로젝트 이름을 입력하세요." },
      ]);
    }
    if (params.repoSlug && !Project.REPO_SLUG_REGEX.test(params.repoSlug)) {
      throw new DomainRuleViolation("저장소 슬러그는 owner/repo 형식이어야 합니다.", [
        { field: "repoSlug", message: "예: org-name/repo-name" },
      ]);
    }
    if (params.ontologyProductKey && !Project.PRODUCT_KEY_REGEX.test(params.ontologyProductKey)) {
      throw new DomainRuleViolation("연결 온톨로지 제품 ID는 product.<slug> 형식이어야 합니다.", [
        { field: "ontologyProductKey", message: "예: product.cowork" },
      ]);
    }
  }
}
