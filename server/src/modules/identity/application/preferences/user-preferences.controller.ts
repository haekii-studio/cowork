import { Controller, Get, HttpCode, Inject, Patch, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import type { AuthPrincipal } from "../../identity.facade";
import { CurrentPrincipal } from "../auth.decorators";
import { AuthGuard } from "../session.guard";
import { UpdateMyPreferencesRequest } from "./user-preferences.requests";
import { UserPreferencesService } from "./user-preferences.service";
import type { UserPreferencesView } from "./user-preferences.views";

@ApiTags("auth")
@Controller("api/v1/auth/me/preferences")
@UseGuards(AuthGuard)
export class UserPreferencesController {
  constructor(
    @Inject(UserPreferencesService) private readonly service: UserPreferencesService,
  ) {}

  @Get()
  @ApiOperation({ summary: "내 계정 선호(프로필·알림·채팅·상태) 조회" })
  getMyPreferences(@CurrentPrincipal() principal: AuthPrincipal): Promise<UserPreferencesView> {
    return this.service.getMyPreferences(principal);
  }

  @Patch()
  @HttpCode(200)
  @ApiOperation({ summary: "내 계정 선호(프로필·알림·채팅·상태) 저장" })
  updateMyPreferences(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(UpdateMyPreferencesRequest) body: UpdateMyPreferencesRequest,
  ): Promise<UserPreferencesView> {
    return this.service.updateMyPreferences(principal, body);
  }
}
