import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { FastifyReply } from "fastify";
import type { CursorSlice } from "../../../shared/persistence/cursor";
import { ValidatedBody, ValidatedQuery } from "../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequirePermissions,
  type AuthPrincipal,
} from "../../identity";
import type { FeedLinkPreview } from "../feed.facade";
import {
  CreateFeedPostRequest,
  FetchLinkPreviewRequest,
  ListFeedQuery,
  PinFeedPostRequest,
  ToggleReactionRequest,
  UploadMediaRequest,
} from "./feed.requests";
import { FeedService } from "./feed.service";
import type { FeedPostView, FeedReactionSummaryView, UploadedMediaView } from "./feed.views";

@ApiTags("feed")
@Controller("api/v1/feed")
@UseGuards(AuthGuard)
export class FeedController {
  constructor(@Inject(FeedService) private readonly service: FeedService) {}

  @Get("posts")
  @ApiOperation({ summary: "권한 범위 기준 피드 타임라인 커서 조회" })
  list(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedQuery(ListFeedQuery) query: ListFeedQuery,
  ): Promise<CursorSlice<FeedPostView>> {
    return this.service.listPosts(principal, query);
  }

  @Post("posts")
  @HttpCode(201)
  @ApiOperation({ summary: "피드 게시물 작성 (이미지·링크 프리뷰·엔티티 참조 지원)" })
  create(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateFeedPostRequest) body: CreateFeedPostRequest,
  ): Promise<FeedPostView> {
    return this.service.createUserPost(principal, body);
  }

  @Post("posts/:postId/reactions")
  @HttpCode(200)
  @ApiOperation({ summary: "게시물 이모지 반응 토글" })
  toggleReaction(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("postId") postId: string,
    @ValidatedBody(ToggleReactionRequest) body: ToggleReactionRequest,
  ): Promise<FeedReactionSummaryView[]> {
    return this.service.toggleReaction(principal, postId, body.emoji);
  }

  @Patch("posts/:postId/pin")
  @HttpCode(200)
  @RequirePermissions("agents.manage")
  @ApiOperation({ summary: "게시물 상단 고정 전환 (관리자 전용)" })
  setPinned(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("postId") postId: string,
    @ValidatedBody(PinFeedPostRequest) body: PinFeedPostRequest,
  ): Promise<FeedPostView> {
    return this.service.setPinned(principal, postId, body.pinned);
  }

  @Delete("posts/:postId")
  @HttpCode(204)
  @ApiOperation({ summary: "게시물 소프트 삭제 (작성자 또는 관리자)" })
  async remove(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("postId") postId: string,
  ): Promise<void> {
    await this.service.deletePost(principal, postId);
  }

  @Post("link-preview")
  @HttpCode(200)
  @ApiOperation({ summary: "외부 URL OpenGraph 메타데이터 안전 추출 (SSRF 방어)" })
  linkPreview(@ValidatedBody(FetchLinkPreviewRequest) body: FetchLinkPreviewRequest): Promise<FeedLinkPreview> {
    return this.service.fetchLinkPreview(body.url);
  }

  @Post("media")
  @HttpCode(201)
  @ApiOperation({ summary: "피드 첨부 이미지 업로드 (4MB 이하 PNG/JPEG/WebP/GIF)" })
  uploadMedia(@ValidatedBody(UploadMediaRequest) body: UploadMediaRequest): Promise<UploadedMediaView> {
    return this.service.uploadMedia(body);
  }

  @Get("media/:filename")
  @ApiOperation({ summary: "업로드된 피드 첨부 이미지 조회 (인증 세션 필요)" })
  async readMedia(
    @Param("filename") filename: string,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const loaded = await this.service.readMedia(filename);
    await reply
      .header("Content-Type", loaded.mimeType)
      .header("X-Content-Type-Options", "nosniff")
      .header("Cache-Control", "private, max-age=31536000, immutable")
      .send(loaded.buffer);
  }
}
