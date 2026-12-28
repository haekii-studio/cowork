import { Controller, Get, HttpCode, Inject, Param, Patch, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody, ValidatedQuery } from "../../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequirePermissions,
  type AuthPrincipal,
} from "../../../identity";
import {
  PluginBindingQuery,
  UpdatePluginAgentBindingRequest,
} from "./plugin-binding.requests";
import { PluginBindingService } from "./plugin-binding.service";
import type {
  PluginAgentBindingsView,
  PluginAgentBindingView,
} from "./plugin-binding.views";

@ApiTags("plugins")
@Controller("api/v1/plugins")
@UseGuards(AuthGuard)
export class PluginBindingController {
  constructor(@Inject(PluginBindingService) private readonly service: PluginBindingService) {}

  @Get(":slug/agents")
  @ApiOperation({ summary: "특정 플러그인과 워크스페이스 에이전트들의 N:M 연결 상태 조회" })
  listAgents(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedQuery(PluginBindingQuery) query: PluginBindingQuery,
  ): Promise<PluginAgentBindingsView> {
    return this.service.listPluginAgents(principal, slug, query.itemType);
  }

  @Patch(":slug/agents/:agentId")
  @HttpCode(200)
  @RequirePermissions("agents.manage")
  @ApiOperation({ summary: "플러그인-에이전트 연결 및 권한 모드 변경 (agents.manage)" })
  updateAgentBinding(
    @Param("slug") slug: string,
    @Param("agentId") agentId: string,
    @ValidatedBody(UpdatePluginAgentBindingRequest) body: UpdatePluginAgentBindingRequest,
  ): Promise<PluginAgentBindingView> {
    return this.service.updatePluginAgentBinding(slug, agentId, body);
  }
}
