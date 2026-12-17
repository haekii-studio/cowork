import crypto from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../shared/domain/clock";
import { BusinessException } from "../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../shared/error/error-code";
import type { CursorSlice } from "../../../shared/persistence/cursor";
import { TX_MANAGER_TOKEN } from "../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../shared/persistence/tx-manager";
import {
  IDENTITY_FACADE_TOKEN,
  type AuthPrincipal,
  type IdentityFacade,
  type UserRole,
} from "../../identity";
import { FeedPost } from "../domain/feed-post";
import { FEED_POST_REPOSITORY, type FeedPostRepository } from "../domain/feed-post.repository";
import { LINK_PREVIEW_FETCHER, type LinkPreviewFetcher } from "../domain/link-preview.fetcher";
import {
  MEDIA_STORAGE_PORT,
  type LoadedMediaResult,
  type MediaStoragePort,
} from "../domain/media-storage.port";
import type {
  FeedLinkPreview,
  FeedReactionEmoji,
  PublishSystemPostCommand,
} from "../feed.facade";
import { FeedErrorCode } from "./feed.error-code";
import { FEED_QUERY, type FeedQuery } from "./feed.query";
import type { CreateFeedPostRequest, ListFeedQuery, UploadMediaRequest } from "./feed.requests";
import type { FeedPostView, FeedReactionSummaryView, UploadedMediaView } from "./feed.views";

@Injectable()
export class FeedService {
  constructor(
    @Inject(FEED_POST_REPOSITORY) private readonly repo: FeedPostRepository,
    @Inject(FEED_QUERY) private readonly query: FeedQuery,
    @Inject(LINK_PREVIEW_FETCHER) private readonly linkPreviewFetcher: LinkPreviewFetcher,
    @Inject(MEDIA_STORAGE_PORT) private readonly mediaStorage: MediaStoragePort,
    @Inject(IDENTITY_FACADE_TOKEN) private readonly identity: IdentityFacade,
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  async listPosts(
    principal: AuthPrincipal,
    query: ListFeedQuery,
  ): Promise<CursorSlice<FeedPostView>> {
    const isAdmin = FeedService.isAdmin(principal.role);
    const projects = await this.identity.listProjectsForPrincipal(principal);
    const allowedProjectIds = projects.map((p) => p.id);

    if (!isAdmin && query.visibility === "admin_only") {
      return { items: [], nextCursor: null };
    }

    return this.tx.inReadTx(() =>
      this.query.list({
        viewerUserId: principal.userId,
        viewerIsAdmin: isAdmin,
        allowedProjectIds,
        q: query.q || undefined,
        kind: query.kind,
        visibility: query.visibility,
        projectId: query.projectId,
        cursor: query.cursor || undefined,
        size: query.size,
      }),
    );
  }

  async createUserPost(
    principal: AuthPrincipal,
    body: CreateFeedPostRequest,
  ): Promise<FeedPostView> {
    const isAdmin = FeedService.isAdmin(principal.role);

    if (!isAdmin && body.visibility === "admin_only") {
      throw new BusinessException(
        CommonErrorCode.FORBIDDEN,
        "운영자 전용 게시물은 owner 또는 admin만 작성할 수 있습니다.",
      );
    }
    if (!isAdmin && body.postKind === "announcement") {
      throw new BusinessException(
        CommonErrorCode.FORBIDDEN,
        "전사 공지는 owner 또는 admin만 등록할 수 있습니다.",
      );
    }
    if (!isAdmin && body.pinned) {
      throw new BusinessException(
        CommonErrorCode.FORBIDDEN,
        "게시물 상단 고정은 owner 또는 admin만 수행할 수 있습니다.",
      );
    }

    let projectId: string | null = null;
    if (body.visibility === "project") {
      const authorizedProjects = await this.identity.listProjectsForPrincipal(principal);
      const target = authorizedProjects.find((p) => p.id === body.projectId);
      if (!target) {
        throw new BusinessException(
          CommonErrorCode.FORBIDDEN,
          "접근 권한이 있는 프로젝트만 게시 대상으로 지정할 수 있습니다.",
        );
      }
      projectId = target.id;
    }

    const post = FeedPost.create({
      id: crypto.randomUUID(),
      authorType: "user",
      authorUserId: principal.userId,
      authorName: principal.displayName,
      authorHandle: principal.email,
      authorAvatarStyle: "aura",
      authorBadge: FeedService.roleBadge(principal.role),
      postKind: body.postKind,
      visibility: body.visibility,
      projectId,
      title: body.title,
      body: body.body,
      media: body.media,
      linkPreviews: body.linkPreviews,
      entityRefs: body.entityRefs,
      tags: body.tags,
      pinned: isAdmin ? Boolean(body.pinned) : false,
      now: this.clock.now(),
    });

    await this.tx.inWriteTx(async () => {
      await this.repo.save(post);
    });

    const view = await this.tx.inReadTx(() =>
      this.query.getPostViewById({
        postId: post.id,
        viewerUserId: principal.userId,
        viewerIsAdmin: isAdmin,
      }),
    );
    if (!view) {
      throw new BusinessException(FeedErrorCode.POST_NOT_FOUND);
    }
    return view;
  }

  async publishSystemPost(command: PublishSystemPostCommand): Promise<{ id: string }> {
    const post = FeedPost.create({
      id: crypto.randomUUID(),
      authorType: command.authorType,
      authorUserId: null,
      authorName: command.authorName,
      authorHandle: command.authorHandle,
      authorAvatarStyle: command.authorAvatarStyle ?? "pastel",
      authorBadge: command.authorBadge ?? (command.authorType === "agent" ? "에이전트" : "시스템"),
      postKind: command.postKind,
      visibility: command.visibility,
      projectId: command.projectId ?? null,
      title: command.title,
      body: command.body,
      media: command.media,
      linkPreviews: command.linkPreviews,
      entityRefs: command.entityRefs,
      tags: command.tags,
      pinned: command.pinned ?? false,
      now: this.clock.now(),
    });

    await this.tx.inWriteTx(async () => {
      await this.repo.save(post);
    });

    return { id: post.id };
  }

  async toggleReaction(
    principal: AuthPrincipal,
    postId: string,
    emoji: FeedReactionEmoji,
  ): Promise<FeedReactionSummaryView[]> {
    const post = await this.tx.inReadTx(() => this.repo.findById(postId));
    if (!post) {
      throw new BusinessException(FeedErrorCode.POST_NOT_FOUND);
    }

    const projects = await this.identity.listProjectsForPrincipal(principal);
    const allowedSet = new Set(projects.map((p) => p.id));
    if (!post.canBeViewedBy(principal.role, allowedSet)) {
      throw new BusinessException(FeedErrorCode.POST_NOT_FOUND);
    }

    await this.tx.inWriteTx(async () => {
      await this.repo.toggleReaction(post.id, principal.userId, emoji);
    });

    return this.tx.inReadTx(() => this.query.listReactionsForPost(post.id, principal.userId));
  }

  async setPinned(
    principal: AuthPrincipal,
    postId: string,
    pinned: boolean,
  ): Promise<FeedPostView> {
    const post = await this.tx.inReadTx(() => this.repo.findById(postId));
    if (!post) {
      throw new BusinessException(FeedErrorCode.POST_NOT_FOUND);
    }

    post.setPinned(pinned, this.clock.now());
    await this.tx.inWriteTx(async () => {
      await this.repo.save(post);
    });

    const view = await this.tx.inReadTx(() =>
      this.query.getPostViewById({
        postId: post.id,
        viewerUserId: principal.userId,
        viewerIsAdmin: FeedService.isAdmin(principal.role),
      }),
    );
    if (!view) {
      throw new BusinessException(FeedErrorCode.POST_NOT_FOUND);
    }
    return view;
  }

  async deletePost(principal: AuthPrincipal, postId: string): Promise<void> {
    const post = await this.tx.inReadTx(() => this.repo.findById(postId));
    if (!post) {
      throw new BusinessException(FeedErrorCode.POST_NOT_FOUND);
    }

    const isAdmin = FeedService.isAdmin(principal.role);
    const isAuthor = post.authorUserId !== null && post.authorUserId === principal.userId;
    if (!isAdmin && !isAuthor) {
      throw new BusinessException(
        CommonErrorCode.FORBIDDEN,
        "본인이 작성한 게시물 또는 관리자만 삭제할 수 있습니다.",
      );
    }

    post.softDelete(this.clock.now());
    await this.tx.inWriteTx(async () => {
      await this.repo.save(post);
    });
  }

  fetchLinkPreview(url: string): Promise<FeedLinkPreview> {
    return this.linkPreviewFetcher.fetch(url);
  }

  async uploadMedia(body: UploadMediaRequest): Promise<UploadedMediaView> {
    const normalized = body.dataBase64.includes(",")
      ? body.dataBase64.slice(body.dataBase64.indexOf(",") + 1)
      : body.dataBase64;
    const buffer = Buffer.from(normalized, "base64");
    if (buffer.length === 0 || buffer.length > 4 * 1024 * 1024) {
      throw new BusinessException(
        FeedErrorCode.UNSUPPORTED_MEDIA,
        "이미지는 4MB 이하만 업로드할 수 있습니다.",
      );
    }
    return this.mediaStorage.saveImage({ buffer, mimeType: body.mimeType });
  }

  async readMedia(filename: string): Promise<LoadedMediaResult> {
    const loaded = await this.mediaStorage.readImage(filename);
    if (!loaded) {
      throw new BusinessException(FeedErrorCode.MEDIA_NOT_FOUND);
    }
    return loaded;
  }

  private static isAdmin(role: UserRole): boolean {
    return role === "owner" || role === "admin";
  }

  private static roleBadge(role: UserRole): string {
    if (role === "owner") return "오너";
    if (role === "admin") return "관리자";
    return "팀원";
  }
}
