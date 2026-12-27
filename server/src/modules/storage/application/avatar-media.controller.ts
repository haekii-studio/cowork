import {
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { FastifyReply } from "fastify";
import { ValidatedBody, ValidatedQuery } from "../../../shared/web/zod-validation";
import { AuthGuard, CurrentPrincipal, type AuthPrincipal } from "../../identity";
import { ReadAvatarMediaQuery, UploadAvatarMediaRequest } from "./avatar-media.requests";
import { AvatarMediaService } from "./avatar-media.service";
import type { UploadedAvatarMediaView } from "./avatar-media.views";

@ApiTags("avatar-media")
@Controller("api/v1/media/avatars")
@UseGuards(AuthGuard)
export class AvatarMediaController {
  private static readonly SAFE_INLINE_IMAGE_MIMES = new Set([
    "image/png",
    "image/jpeg",
    "image/jpg",
    "image/webp",
    "image/gif",
    "image/avif",
  ]);

  constructor(@Inject(AvatarMediaService) private readonly service: AvatarMediaService) {}

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: "프로필 · 에이전트 아바타 이미지 업로드 (CAS · WebP 변형 · 지배적 색상)" })
  upload(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(UploadAvatarMediaRequest) body: UploadAvatarMediaRequest,
  ): Promise<UploadedAvatarMediaView> {
    return this.service.uploadAvatar(principal, body);
  }

  @Get(":blobId")
  @ApiOperation({ summary: "아바타 이미지 및 WebP 파생 변형 조회" })
  async read(
    @Param("blobId") blobId: string,
    @ValidatedQuery(ReadAvatarMediaQuery) query: ReadAvatarMediaQuery,
    @Headers("if-none-match") ifNoneMatch: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const content = await this.service.readAvatar(blobId, query.variant);
    if (ifNoneMatch && ifNoneMatch.trim() === content.etag) {
      reply.code(304).header("ETag", content.etag).send();
      return;
    }
    const normalizedMime = content.mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
    const isSafeInlineImage = AvatarMediaController.SAFE_INLINE_IMAGE_MIMES.has(normalizedMime);
    reply
      .header("Content-Type", isSafeInlineImage ? normalizedMime : "application/octet-stream")
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Security-Policy", "sandbox; default-src 'none'")
      .header("ETag", content.etag)
      .header("Cache-Control", "private, max-age=31536000, immutable")
      .header("Content-Disposition", isSafeInlineImage ? "inline" : "attachment")
      .send(content.buffer);
  }
}
