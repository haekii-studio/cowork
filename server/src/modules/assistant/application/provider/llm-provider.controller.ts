import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequirePermissions,
  type AuthPrincipal,
} from "../../../identity";
import type { LlmProviderView } from "../assistant.views";
import { CreateLlmProviderRequest, UpdateLlmProviderRequest } from "./llm-provider.requests";
import { LlmProviderService } from "./llm-provider.service";

@ApiTags("admin-llm-providers")
@Controller("api/v1/admin/llm-providers")
@UseGuards(AuthGuard)
@RequirePermissions("agents.manage")
export class LlmProviderController {
  constructor(@Inject(LlmProviderService) private readonly service: LlmProviderService) {}

  @Get()
  @ApiOperation({ summary: "등록된 조직 LLM 프로바이더 목록 조회 (API 키 마스킹)" })
  list(): Promise<LlmProviderView[]> {
    return this.service.list();
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: "조직 LLM 프로바이더 등록 (AES-256-GCM 암호화 저장)" })
  create(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateLlmProviderRequest) body: CreateLlmProviderRequest,
  ): Promise<LlmProviderView> {
    return this.service.create(principal, body);
  }

  @Patch(":id")
  @HttpCode(200)
  @ApiOperation({ summary: "조직 LLM 프로바이더 수정 및 기본값 전환" })
  update(
    @Param("id") id: string,
    @ValidatedBody(UpdateLlmProviderRequest) body: UpdateLlmProviderRequest,
  ): Promise<LlmProviderView> {
    return this.service.update(id, body);
  }

  @Delete(":id")
  @HttpCode(204)
  @ApiOperation({ summary: "조직 LLM 프로바이더 삭제" })
  async remove(@Param("id") id: string): Promise<void> {
    await this.service.remove(id);
  }
}
