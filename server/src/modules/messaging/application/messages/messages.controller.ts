import {
  Controller,
  Delete,
  Get,
  Headers,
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
import { ValidatedBody, ValidatedQuery } from "../../../../shared/web/zod-validation";
import { AuthGuard, CurrentPrincipal, type AuthPrincipal } from "../../../identity";
import {
  DownloadAttachmentQuery,
  EditMessageRequest,
  ListMessagesQuery,
  ListRoomAttachmentsQuery,
  SendMessageRequest,
  SyncLocalRunRequest,
  ToggleReactionRequest,
  UploadAttachmentRequest,
} from "../messaging.requests";
import type {
  ChatAttachmentView,
  ChatMessagesPageView,
  ChatMessageView,
  ChatReactionSummaryView,
  SyncLocalRunResultView,
} from "../messaging.views";
import { MessagesService } from "./messages.service";

@ApiTags("messaging")
@Controller("api/v1/messages")
@UseGuards(AuthGuard)
export class MessagesController {
  // SVG(image/svg+xml) 등 스크립트 실행 가능한 형식은 inline 서빙을 금지하고 래스터 이미지만 허용합니다.
  private static readonly SAFE_INLINE_IMAGE_MIMES = new Set([
    "image/png",
    "image/jpeg",
    "image/jpg",
    "image/webp",
    "image/gif",
    "image/avif",
  ]);

  constructor(@Inject(MessagesService) private readonly messagesService: MessagesService) {}

  @Get("rooms/:roomId/messages")
  @ApiOperation({ summary: "대화방 메시지 커서 조회 (beforeSeq / afterSeq / q 검색)" })
  listMessages(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
    @ValidatedQuery(ListMessagesQuery) query: ListMessagesQuery,
  ): Promise<ChatMessagesPageView> {
    return this.messagesService.listMessages(principal, roomId, query);
  }

  @Post("rooms/:roomId/messages")
  @HttpCode(201)
  @ApiOperation({ summary: "메시지 전송 (멱등 clientMsgId · 첨부 연결 · 봇 자동/멘션 실행)" })
  sendMessage(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
    @ValidatedBody(SendMessageRequest) body: SendMessageRequest,
  ): Promise<ChatMessageView> {
    return this.messagesService.sendMessage(principal, roomId, body);
  }

  @Post("rooms/:roomId/local-runs")
  @HttpCode(201)
  @ApiOperation({ summary: "로컬 프로바이더 완료 턴 동기화 (멱등 clientRunId · bot_dm 전용)" })
  syncLocalRun(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
    @ValidatedBody(SyncLocalRunRequest) body: SyncLocalRunRequest,
  ): Promise<SyncLocalRunResultView> {
    return this.messagesService.syncLocalRun(principal, roomId, body);
  }

  @Patch("rooms/:roomId/messages/:messageId")
  @HttpCode(200)
  @ApiOperation({ summary: "본인 텍스트 메시지 수정 (수정 가능 시간 정책 적용)" })
  editMessage(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
    @Param("messageId") messageId: string,
    @ValidatedBody(EditMessageRequest) body: EditMessageRequest,
  ): Promise<ChatMessageView> {
    return this.messagesService.editMessage(principal, roomId, messageId, body);
  }

  @Delete("rooms/:roomId/messages/:messageId")
  @HttpCode(204)
  @ApiOperation({ summary: "본인 메시지 소프트 삭제" })
  deleteMessage(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
    @Param("messageId") messageId: string,
  ): Promise<void> {
    return this.messagesService.deleteMessage(principal, roomId, messageId);
  }

  @Post("rooms/:roomId/messages/:messageId/reactions")
  @HttpCode(200)
  @ApiOperation({ summary: "메시지 이모지 반응 토글" })
  toggleReaction(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
    @Param("messageId") messageId: string,
    @ValidatedBody(ToggleReactionRequest) body: ToggleReactionRequest,
  ): Promise<ChatReactionSummaryView[]> {
    return this.messagesService.toggleReaction(principal, roomId, messageId, body);
  }

  @Get("rooms/:roomId/attachments")
  @ApiOperation({ summary: "대화방 공유 파일 목록 조회" })
  listAttachments(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
    @ValidatedQuery(ListRoomAttachmentsQuery) query: ListRoomAttachmentsQuery,
  ): Promise<ChatAttachmentView[]> {
    return this.messagesService.listRoomAttachments(principal, roomId, query.limit);
  }

  @Post("rooms/:roomId/attachments")
  @HttpCode(201)
  @ApiOperation({ summary: "대화방 파일 첨부 업로드 (CAS 저장 · 최대 15MB)" })
  uploadAttachment(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
    @ValidatedBody(UploadAttachmentRequest) body: UploadAttachmentRequest,
  ): Promise<ChatAttachmentView> {
    return this.messagesService.uploadAttachment(principal, roomId, body);
  }

  @Get("attachments/:attachmentId/raw")
  @ApiOperation({ summary: "대화방 멤버십 검증 후 첨부 파일(또는 WebP 파생 변형) 다운로드" })
  async downloadAttachment(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("attachmentId") attachmentId: string,
    @ValidatedQuery(DownloadAttachmentQuery) query: DownloadAttachmentQuery,
    @Headers("if-none-match") ifNoneMatch: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const { attachment, buffer, mimeType, etag } = await this.messagesService.downloadAttachment(
      principal,
      attachmentId,
      query.variant,
    );
    if (ifNoneMatch && ifNoneMatch.trim() === etag) {
      reply.code(304).header("ETag", etag).send();
      return;
    }
    const normalizedMime = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
    const isSafeInlineImage = MessagesController.SAFE_INLINE_IMAGE_MIMES.has(normalizedMime);
    const disposition = isSafeInlineImage ? "inline" : "attachment";
    reply
      .header("Content-Type", isSafeInlineImage ? normalizedMime : "application/octet-stream")
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Security-Policy", "sandbox; default-src 'none'")
      .header("ETag", etag)
      .header("Cache-Control", "private, max-age=31536000, immutable")
      .header(
        "Content-Disposition",
        `${disposition}; filename*=UTF-8''${encodeURIComponent(attachment.fileName)}`,
      )
      .send(buffer);
  }
}
