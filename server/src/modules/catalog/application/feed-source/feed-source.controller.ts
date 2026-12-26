import { Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequirePermissions,
  RequireScope,
  type AuthPrincipal,
} from "../../../identity";
import type { FeedSourceView, SyncFeedResultView } from "../catalog.views";
import {
  CreateFeedSourceRequest,
  UpdateFeedSourceRequest,
} from "./feed-source.requests";
import { FeedSourceService } from "./feed-source.service";

@ApiTags("catalog")
@Controller("api/v1/catalog/feed-sources")
@UseGuards(AuthGuard)
export class FeedSourceController {
  constructor(@Inject(FeedSourceService) private readonly feedService: FeedSourceService) {}

  @Get()
  @RequirePermissions("knowledge.read")
  @RequireScope("catalog:read")
  @ApiOperation({ summary: "단방향 공개/제품 피드 소스 목록 조회 (관리자 전용)" })
  list(): Promise<FeedSourceView[]> {
    return this.feedService.listFeedSources();
  }

  @Post()
  @HttpCode(201)
  @RequirePermissions("knowledge.write")
  @RequireScope("catalog:write")
  @ApiOperation({ summary: "단방향 수집 피드 소스 등록" })
  create(@ValidatedBody(CreateFeedSourceRequest) body: CreateFeedSourceRequest): Promise<FeedSourceView> {
    return this.feedService.createFeedSource(body);
  }

  @Post(":slug/sync")
  @HttpCode(200)
  @RequirePermissions("knowledge.write")
  @RequireScope("catalog:write")
  @ApiOperation({ summary: "지정 피드 소스 단방향(Public -> Private) 즉시 동기화 실행" })
  sync(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
  ): Promise<SyncFeedResultView> {
    return this.feedService.syncFeedSource(slug, principal.userId);
  }

  @Patch(":slug")
  @HttpCode(200)
  @RequirePermissions("knowledge.write")
  @RequireScope("catalog:write")
  @ApiOperation({ summary: "공개 피드 소스 활성/비활성 전환" })
  update(
    @Param("slug") slug: string,
    @ValidatedBody(UpdateFeedSourceRequest) body: UpdateFeedSourceRequest,
  ): Promise<FeedSourceView> {
    return this.feedService.updateFeedSource(slug, body);
  }

  @Delete(":slug")
  @HttpCode(204)
  @RequirePermissions("knowledge.write")
  @RequireScope("catalog:write")
  @ApiOperation({ summary: "피드 소스 소프트 삭제" })
  async remove(@Param("slug") slug: string): Promise<void> {
    await this.feedService.deleteFeedSource(slug);
  }
}
