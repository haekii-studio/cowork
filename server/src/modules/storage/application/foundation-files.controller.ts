import {
  Controller,
  Delete,
  Get,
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
import { ListAppFilesQuery, UploadAppFileRequest } from "./storage.requests";
import type { AppFileView } from "./storage.views";

@ApiTags("foundation-files")
@Controller("api/v1/foundation/files")
@UseGuards(OAuthScopeGuard)
export class FoundationFilesController {
  constructor(@Inject(AppFileService) private readonly appFileService: AppFileService) {}

  @Post()
  @HttpCode(201)
  @RequireOAuthScopes("files:write")
  @ApiOperation({ summary: "인앱 격리 파일 업로드 (CAS 중복 제거, Bearer files:write)" })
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
  @ApiOperation({ summary: "인앱 파일 원본 바이너리 다운로드 (Bearer files:read)" })
  async download(
    @CurrentOAuthContext() oauth: OAuthAccessContext,
    @Param("id") id: string,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const { file, buffer } = await this.appFileService.downloadFile(oauth, id);
    reply
      .header("Content-Type", file.mimeType)
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`)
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
