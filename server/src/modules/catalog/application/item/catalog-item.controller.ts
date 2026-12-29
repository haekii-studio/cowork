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
import { BusinessException } from "../../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../../shared/error/error-code";
import type { CursorSlice } from "../../../../shared/persistence/cursor";
import {
  normalizeQueryList,
  ValidatedBody,
  ValidatedParam,
  ValidatedQuery,
} from "../../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequirePermissions,
  RequireScope,
  type AuthPrincipal,
} from "../../../identity";
import type {
  CatalogItemDetail,
  CatalogItemSummary,
  CatalogItemType,
  CatalogSkillFileDetail,
} from "../../catalog.facade";
import type { UpsertCatalogItemView } from "../catalog.views";
import {
  catalogItemTypeSchema,
  CreateCatalogItemRequest,
  SearchCatalogQuery,
  SkillFileQuery,
  UpdateCatalogItemRequest,
} from "./catalog-item.requests";
import { CatalogItemService } from "./catalog-item.service";

@ApiTags("catalog")
@Controller("api/v1/catalog")
@UseGuards(AuthGuard)
export class CatalogItemController {
  constructor(@Inject(CatalogItemService) private readonly itemService: CatalogItemService) {}

  @Get("items")
  @RequireScope("catalog:read")
  @ApiOperation({ summary: "마켓스토어 카탈로그 항목(스킬·MCP·번들) 커서 기반 탐색" })
  list(
    @ValidatedQuery(SearchCatalogQuery) query: SearchCatalogQuery,
  ): Promise<CursorSlice<CatalogItemSummary>> {
    return this.itemService.search({
      q: query.q || undefined,
      itemType: query.itemType,
      visibility: query.visibility,
      audience: query.audience,
      runtime: query.runtime,
      compatibleWith: query.compatibleWith,
      status: query.status,
      tags: normalizeQueryList(query.tags),
      cursor: query.cursor || undefined,
      size: query.size,
    });
  }

  @Get("items/:itemType/:slug")
  @RequireScope("catalog:read")
  @ApiOperation({ summary: "카탈로그 항목 상세 조회" })
  getOne(
    @ValidatedParam("itemType", catalogItemTypeSchema) itemType: CatalogItemType,
    @Param("slug") slug: string,
  ): Promise<CatalogItemDetail> {
    return this.itemService.getDetail(itemType, slug);
  }

  @Get("skills/:slug/file")
  @RequireScope("catalog:read")
  @ApiOperation({ summary: "스킬 하위 참조 파일(references/*) 단건 메타 및 텍스트 로드" })
  getSkillFile(
    @Param("slug") slug: string,
    @ValidatedQuery(SkillFileQuery) query: SkillFileQuery,
  ): Promise<CatalogSkillFileDetail> {
    return this.itemService.getSkillFile(slug, query.path, { itemType: query.itemType });
  }

  @Get("skills/:slug/file/raw")
  @RequireScope("catalog:read")
  @ApiOperation({ summary: "스킬 하위 첨부 파일(텍스트·이미지·문서 등 바이너리 포함) 원본 스트림" })
  async getSkillFileRaw(
    @Param("slug") slug: string,
    @ValidatedQuery(SkillFileQuery) query: SkillFileQuery,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const file = await this.itemService.getSkillFileRaw(slug, query.path, {
      itemType: query.itemType,
    });
    const filename = file.relPath.split("/").pop() ?? "file";
    const safeFilename = filename.replace(/["\\\r\n]/g, "_");
    const isPreviewableImage =
      file.mimeType.startsWith("image/") && file.mimeType !== "image/svg+xml";
    const disposition = isPreviewableImage ? "inline" : "attachment";

    void reply
      .header("Content-Type", file.mimeType)
      .header("Content-Disposition", `${disposition}; filename="${safeFilename}"`)
      .header("Content-Security-Policy", "sandbox; default-src 'none'")
      .header("ETag", `"${file.contentHash}"`)
      .header("Cache-Control", "private, max-age=300")
      .header("X-Content-Type-Options", "nosniff")
      .send(file.buffer);
  }

  @Post("items")
  @HttpCode(201)
  @RequireScope("catalog:write")
  @ApiOperation({
    summary: "사내 Private 또는 공개 카탈로그 항목 등록 (일반 팀원은 needs-review 초안만 허용)",
  })
  create(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateCatalogItemRequest) body: CreateCatalogItemRequest,
  ): Promise<UpsertCatalogItemView> {
    const canWriteVerified =
      principal.role === "owner" || (principal.permissions ?? []).includes("knowledge.write");
    if (!canWriteVerified) {
      if (body.status === "verified") {
        throw new BusinessException(
          CommonErrorCode.FORBIDDEN,
          "카탈로그 verified 승인은 knowledge.write 권한이 필요합니다.",
        );
      }
      return this.itemService.createItem({ ...body, status: "needs-review" }, principal.userId);
    }
    return this.itemService.createItem(body, principal.userId);
  }

  @Patch("items/:itemType/:slug")
  @HttpCode(200)
  @RequireScope("catalog:write")
  @ApiOperation({ summary: "카탈로그 항목 수정 (일반 팀원은 needs-review 전환)" })
  update(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedParam("itemType", catalogItemTypeSchema) itemType: CatalogItemType,
    @Param("slug") slug: string,
    @ValidatedBody(UpdateCatalogItemRequest) body: UpdateCatalogItemRequest,
  ): Promise<UpsertCatalogItemView> {
    const canWriteVerified =
      principal.role === "owner" || (principal.permissions ?? []).includes("knowledge.write");
    if (!canWriteVerified) {
      if (body.status === "verified") {
        throw new BusinessException(
          CommonErrorCode.FORBIDDEN,
          "카탈로그 verified 승인은 knowledge.write 권한이 필요합니다.",
        );
      }
      return this.itemService.updateItem(
        itemType,
        slug,
        { ...body, status: "needs-review" },
        principal.userId,
      );
    }
    return this.itemService.updateItem(itemType, slug, body, principal.userId);
  }

  @Delete("items/:itemType/:slug")
  @HttpCode(204)
  @RequirePermissions("knowledge.write")
  @RequireScope("catalog:write")
  @ApiOperation({ summary: "카탈로그 항목 소프트 삭제" })
  async remove(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedParam("itemType", catalogItemTypeSchema) itemType: CatalogItemType,
    @Param("slug") slug: string,
  ): Promise<void> {
    await this.itemService.deleteItem(itemType, slug, principal.userId);
  }
}
