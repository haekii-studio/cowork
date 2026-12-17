import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../shared/domain/entity-data";
import type {
  FeedAuthorType,
  FeedAvatarStyle,
  FeedLinkPreview,
  FeedMediaAttachment,
  FeedPostKind,
  FeedVisibility,
} from "../feed.facade";

export class FeedPost {
  private static readonly MAX_TITLE_LENGTH = 160;
  private static readonly MAX_BODY_LENGTH = 8000;
  private static readonly MAX_MEDIA_COUNT = 4;
  private static readonly MAX_LINKS_COUNT = 3;
  private static readonly MAX_TAGS_COUNT = 10;
  private static readonly ENTITY_KEY_REGEX =
    /^(?:infra|secret|product|policy|role|glossary|hr)\.[a-z0-9.-]+$/;

  readonly id!: string;
  readonly authorType!: FeedAuthorType;
  readonly authorUserId!: string | null;
  readonly authorName!: string;
  readonly authorHandle!: string;
  readonly authorAvatarStyle!: FeedAvatarStyle;
  readonly authorBadge!: string | null;
  readonly postKind!: FeedPostKind;
  readonly visibility!: FeedVisibility;
  readonly projectId!: string | null;
  readonly title!: string;
  readonly body!: string;
  readonly media!: ReadonlyArray<FeedMediaAttachment>;
  readonly linkPreviews!: ReadonlyArray<FeedLinkPreview>;
  readonly entityRefs!: ReadonlyArray<string>;
  readonly tags!: ReadonlyArray<string>;
  readonly pinned!: boolean;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<FeedPost>) {
    Object.assign(this, data);
  }

  static create(params: {
    id: string;
    authorType: FeedAuthorType;
    authorUserId: string | null;
    authorName: string;
    authorHandle: string;
    authorAvatarStyle?: FeedAvatarStyle;
    authorBadge?: string | null;
    postKind: FeedPostKind;
    visibility: FeedVisibility;
    projectId?: string | null;
    title?: string;
    body: string;
    media?: ReadonlyArray<FeedMediaAttachment>;
    linkPreviews?: ReadonlyArray<FeedLinkPreview>;
    entityRefs?: ReadonlyArray<string>;
    tags?: ReadonlyArray<string>;
    pinned?: boolean;
    now: Date;
  }): FeedPost {
    const normalizedTitle = (params.title ?? "").trim();
    const normalizedBody = params.body.trim();
    const normalizedAuthorName = params.authorName.trim();
    const normalizedAuthorHandle = params.authorHandle.trim();
    const normalizedMedia = (params.media ?? []).slice(0, FeedPost.MAX_MEDIA_COUNT).map((item) => ({
      url: item.url.trim(),
      alt: item.alt.trim().slice(0, 180),
      mimeType: item.mimeType,
    }));
    const normalizedLinks = (params.linkPreviews ?? []).slice(0, FeedPost.MAX_LINKS_COUNT);
    const normalizedRefs = Array.from(
      new Set(
        (params.entityRefs ?? [])
          .map((ref) => ref.trim().toLowerCase())
          .filter((ref) => FeedPost.ENTITY_KEY_REGEX.test(ref)),
      ),
    ).slice(0, 12);
    const normalizedTags = Array.from(
      new Set(
        (params.tags ?? [])
          .map((tag) => tag.trim().toLowerCase())
          .filter((tag) => tag.length > 0 && tag.length <= 32),
      ),
    ).slice(0, FeedPost.MAX_TAGS_COUNT);

    FeedPost.validateFields({
      authorName: normalizedAuthorName,
      authorHandle: normalizedAuthorHandle,
      title: normalizedTitle,
      body: normalizedBody,
      visibility: params.visibility,
      projectId: params.projectId ?? null,
      media: normalizedMedia,
    });

    return new FeedPost({
      id: params.id,
      authorType: params.authorType,
      authorUserId: params.authorUserId,
      authorName: normalizedAuthorName,
      authorHandle: normalizedAuthorHandle,
      authorAvatarStyle: params.authorAvatarStyle ?? "aura",
      authorBadge: params.authorBadge?.trim() || null,
      postKind: params.postKind,
      visibility: params.visibility,
      projectId: params.visibility === "project" ? (params.projectId ?? null) : null,
      title: normalizedTitle,
      body: normalizedBody,
      media: normalizedMedia,
      linkPreviews: normalizedLinks,
      entityRefs: normalizedRefs,
      tags: normalizedTags,
      pinned: Boolean(params.pinned),
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(row: EntityData<FeedPost>): FeedPost {
    return new FeedPost(row);
  }

  setPinned(pinned: boolean, now: Date): void {
    this.assign({ pinned, updatedAt: now });
  }

  softDelete(now: Date): void {
    this.assign({ deletedAt: now, updatedAt: now });
  }

  canBeViewedBy(role: "owner" | "admin" | "member", allowedProjectIds: ReadonlySet<string>): boolean {
    if (this.deletedAt !== null) return false;
    if (role === "owner" || role === "admin") return true;
    if (this.visibility === "admin_only") return false;
    if (this.visibility === "project") {
      return this.projectId !== null && allowedProjectIds.has(this.projectId);
    }
    return true;
  }

  private assign(patch: Partial<EntityData<FeedPost>>): void {
    Object.assign(this, patch);
  }

  private static validateFields(params: {
    authorName: string;
    authorHandle: string;
    title: string;
    body: string;
    visibility: FeedVisibility;
    projectId: string | null;
    media: ReadonlyArray<FeedMediaAttachment>;
  }): void {
    if (!params.authorName || params.authorName.length > 100) {
      throw new DomainRuleViolation("작성자 이름은 1~100자여야 합니다.");
    }
    if (!params.authorHandle || params.authorHandle.length > 120) {
      throw new DomainRuleViolation("작성자 식별자는 1~120자여야 합니다.");
    }
    if (params.title.length > FeedPost.MAX_TITLE_LENGTH) {
      throw new DomainRuleViolation(
        `게시물 제목은 최대 ${FeedPost.MAX_TITLE_LENGTH}자까지 입력할 수 있습니다.`,
      );
    }
    if (!params.body || params.body.length > FeedPost.MAX_BODY_LENGTH) {
      throw new DomainRuleViolation(
        `게시물 본문은 1~${FeedPost.MAX_BODY_LENGTH}자여야 합니다.`,
      );
    }
    if (params.visibility === "project" && !params.projectId) {
      throw new DomainRuleViolation("프로젝트 한정 게시물은 대상 프로젝트를 지정해야 합니다.", [
        { field: "projectId", message: "대상 프로젝트를 선택하세요." },
      ]);
    }
    for (const item of params.media) {
      const safe =
        item.url.startsWith("/api/v1/feed/media/") ||
        item.url.startsWith("https://") ||
        item.url.startsWith("http://");
      if (!safe) {
        throw new DomainRuleViolation("허용되지 않은 미디어 URL 형식입니다.");
      }
    }
  }
}
