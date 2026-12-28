import { Controller, Get, HttpCode, Inject, Param, Post, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody, ValidatedQuery } from "../../../../shared/web/zod-validation";
import { AuthGuard, CurrentPrincipal, type AuthPrincipal } from "../../../identity";
import { BuilderPluginToolsQuery, TestBuilderToolRequest } from "./builder-tester.requests";
import { BuilderTesterService } from "./builder-tester.service";
import type { BuilderPluginToolsView, BuilderToolTestResultView } from "./builder-tester.views";

@ApiTags("builder")
@Controller("api/v1/builder")
@UseGuards(AuthGuard)
export class BuilderTesterController {
  constructor(@Inject(BuilderTesterService) private readonly service: BuilderTesterService) {}

  @Get("plugins/:slug/tools")
  @ApiOperation({ summary: "빌더 연결 테스터용 플러그인(또는 _cowork 코어) 도구 목록 조회" })
  listTools(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedQuery(BuilderPluginToolsQuery) query: BuilderPluginToolsQuery,
  ): Promise<BuilderPluginToolsView> {
    return this.service.listTools(principal, slug, query.itemType);
  }

  @Post("plugins/:slug/test")
  @HttpCode(200)
  @ApiOperation({ summary: "빌더 연결 테스터 도구 단건 실행 (쓰기 도구는 관리자 권한 필수)" })
  testTool(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedBody(TestBuilderToolRequest) body: TestBuilderToolRequest,
  ): Promise<BuilderToolTestResultView> {
    return this.service.testTool(principal, slug, body);
  }
}
