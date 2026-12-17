import { Controller, Delete, Get, HttpCode, Inject, Param, Post, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import type { AuthPrincipal } from "../../identity.facade";
import type { IssuedPatView, PatView } from "../identity.views";
import { CurrentPrincipal } from "../auth.decorators";
import { AuthGuard } from "../session.guard";
import { CreatePatRequest } from "./pat.requests";
import { PatService } from "./pat.service";

@ApiTags("tokens")
@Controller("api/v1/tokens")
@UseGuards(AuthGuard)
export class PatController {
  constructor(@Inject(PatService) private readonly patService: PatService) {}

  @Get()
  @ApiOperation({ summary: "내 Personal Access Token 목록 조회" })
  list(@CurrentPrincipal() principal: AuthPrincipal): Promise<PatView[]> {
    return this.patService.listMyTokens(principal.userId);
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: "새 PAT 발급 (rawToken은 응답 시 1회만 반환)" })
  create(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreatePatRequest) body: CreatePatRequest,
  ): Promise<IssuedPatView> {
    return this.patService.createToken(principal, body);
  }

  @Delete(":id")
  @HttpCode(204)
  @ApiOperation({ summary: "PAT 폐기" })
  async revoke(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
  ): Promise<void> {
    await this.patService.revokeToken(principal, id);
  }
}
