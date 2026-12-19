import { Controller, Get, HttpCode, Inject, Param, Post, Res, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { FastifyReply } from "fastify";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import { AuthGuard, RequireScope } from "../../../identity";
import type { StoredCatalogMediaResult } from "../../domain/storage/catalog-media-storage.port";
import { UploadCatalogMediaRequest } from "./catalog-media.requests";
import { CatalogMediaService } from "./catalog-media.service";

@ApiTags("catalog")
@Controller("api/v1/catalog/media")
@UseGuards(AuthGuard)
export class CatalogMediaController {
  constructor(
    @Inject(CatalogMediaService) private readonly mediaService: CatalogMediaService,
  ) {}

  @Post()
  @HttpCode(201)
  @RequireScope("catalog:write")
  @ApiOperation({ summary: "마켓스토어 아이콘·커버·스크린샷 이미지 업로드 (4MB 이하)" })
  uploadMedia(
    @ValidatedBody(UploadCatalogMediaRequest) body: UploadCatalogMediaRequest,
  ): Promise<StoredCatalogMediaResult> {
    return this.mediaService.uploadMedia(body);
  }

  @Get(":filename")
  @ApiOperation({ summary: "업로드된 마켓스토어 이미지 조회 (인증 세션 필요)" })
  async readMedia(
    @Param("filename") filename: string,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const loaded = await this.mediaService.readMedia(filename);
    await reply
      .header("Content-Type", loaded.mimeType)
      .header("X-Content-Type-Options", "nosniff")
      .header("Cache-Control", "private, max-age=31536000, immutable")
      .send(loaded.buffer);
  }
}
