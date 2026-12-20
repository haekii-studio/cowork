import {
  Controller,
  Delete,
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
import {
  CurrentOAuthContext,
  OAuthScopeGuard,
  RequireOAuthScopes,
  type OAuthAccessContext,
} from "../../identity";
import { AppFileService } from "./app-file.service";
import {
  DownloadAppFileQuery,
  ListAppFilesQuery,
  UploadAppFileRequest,
} from "./storage.requests";
import type { AppFileView } from "./storage.views";

@ApiTags("foundation-files")
@Controller("api/v1/foundation/files")
@UseGuards(OAuthScopeGuard)
export class FoundationFilesController {
  private static readonly SAFE_INLINE_IMAGE_MIMES = new Set([
    "image/png",
    "image/jpeg",
    "image/jpg",
    "image/webp",
    "image/gif",
    "image/avif",
  ]);

  constructor(@Inject(AppFileService) private readonly appFileService: AppFileService) {}

  @Post()
  @HttpCode(201)
  @RequireOAuthScopes("files:write")
  @ApiOperation({ summary: "인앱 격리 파일 업로드 (Active Storage CAS · 이미지 메타/WebP 변형)" })
  upload(
    @CurrentOAuthContext() oauth: OAuthAccessContext,
    @ValidatedBody(UploadAppFileRequest) body: UploadAppFileRequest,
  ): Promise<AppFileView> {
    return this.appFileService.uploadFile(oauth, body);
  }

  @Get()
  @RequireOAuthScopes("files:read")
  @ApiOperation({ summary: "인앱 소속 파일 목록 조회 (Bearer files:read)" })
  list(
    @CurrentOAuthContext() oauth: OAuthAccessContext,
    @ValidatedQuery(ListAppFilesQuery) query: ListAppFilesQuery,
  ): Promise<AppFileView[]> {
    return this.appFileService.listFiles(oauth, query.limit);
  }

  @Get(":id")
  @RequireOAuthScopes("files:read")
  @ApiOperation({ summary: "인앱 파일 메타데이터 조회 (Bearer files:read)" })
  getMeta(
    @CurrentOAuthContext() oauth: OAuthAccessContext,
    @Param("id") id: string,
  ): Promise<AppFileView> {
    return this.appFileService.getFileMetadata(oauth, id);
  }

  @Get(":id/raw")
  @RequireOAuthScopes("files:read")
  @ApiOperation({ summary: "인앱 파일 바이너리/파생 변형 다운로드 (Bearer files:read)" })
  async download(
    @CurrentOAuthContext() oauth: OAuthAccessContext,
    @Param("id") id: string,
    @ValidatedQuery(DownloadAppFileQuery) query: DownloadAppFileQuery,
    @Headers("if-none-match") ifNoneMatch: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const { file, buffer, mimeType, etag } = await this.appFileService.downloadFile(
      oauth,
      id,
      query.variant,
    );
    if (ifNoneMatch && ifNoneMatch.trim() === etag) {
      reply.code(304).header("ETag", etag).send();
      return;
    }
    const normalizedMime = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
    const isSafeInlineImage = FoundationFilesController.SAFE_INLINE_IMAGE_MIMES.has(normalizedMime);
    const disposition = isSafeInlineImage ? "inline" : "attachment";
    reply
      .header("Content-Type", isSafeInlineImage ? normalizedMime : "application/octet-stream")
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Security-Policy", "sandbox; default-src 'none'")
      .header("ETag", etag)
      .header("Cache-Control", "private, max-age=31536000, immutable")
      .header(
        "Content-Disposition",
        `${disposition}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      )
      .send(buffer);
  }

  @Delete(":id")
  @HttpCode(204)
  @RequireOAuthScopes("files:write")
  @ApiOperation({ summary: "인앱 파일 소프트 삭제 (Bearer files:write)" })
  remove(
    @CurrentOAuthContext() oauth: OAuthAccessContext,
    @Param("id") id: string,
  ): Promise<void> {
    return this.appFileService.deleteFile(oauth, id);
  }
}
