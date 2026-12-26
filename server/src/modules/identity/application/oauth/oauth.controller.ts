import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import type { AuthPrincipal, OAuthAccessContext } from "../../identity.facade";
import { CurrentOAuthContext, CurrentPrincipal, RequireOAuthScopes } from "../auth.decorators";
import type {
  OAuthAuthorizeDecideView,
  OAuthClientPreviewView,
  OAuthGrantView,
  OAuthTokenView,
  OAuthUserInfoView,
} from "../identity.views";
import { OAuthScopeGuard } from "../oauth-scope.guard";
import { AuthGuard } from "../session.guard";
import {
  OAuthAuthorizeDecideRequest,
  OAuthRevokeRequest,
  OAuthTokenRequest,
} from "./oauth.requests";
import { OAuthService } from "./oauth.service";

@ApiTags("oauth")
@Controller("api/v1/oauth")
export class OAuthController {
  constructor(@Inject(OAuthService) private readonly oauthService: OAuthService) {}

  @Get("clients/:clientId")
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "OAuth 동의 화면용 클라이언트 정보 조회" })
  getClientPreview(@Param("clientId") clientId: string): Promise<OAuthClientPreviewView> {
    return this.oauthService.getClientPreview(clientId);
  }

  @Post("authorize/decide")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "인앱 OAuth 2.0 1클릭 동의 확인 및 인가 코드 발급" })
  authorizeDecide(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(OAuthAuthorizeDecideRequest) body: OAuthAuthorizeDecideRequest,
  ): Promise<OAuthAuthorizeDecideView> {
    return this.oauthService.authorizeDecide(principal, body);
  }

  @Post("token")
  @HttpCode(200)
  @ApiOperation({ summary: "OAuth 2.0 PKCE 인가 코드 또는 리프레시 토큰 교환" })
  exchangeToken(@ValidatedBody(OAuthTokenRequest) body: OAuthTokenRequest): Promise<OAuthTokenView> {
    return this.oauthService.exchangeToken(body);
  }

  @Post("revoke")
  @HttpCode(204)
  @ApiOperation({ summary: "OAuth 액세스·리프레시 토큰 즉시 무효화" })
  revokeToken(@ValidatedBody(OAuthRevokeRequest) body: OAuthRevokeRequest): Promise<void> {
    return this.oauthService.revokeRawToken(body.token);
  }

  @Get("userinfo")
  @UseGuards(OAuthScopeGuard)
  @RequireOAuthScopes("identity:read")
  @ApiOperation({ summary: "인앱용 사용자 신원·역할·그룹 조회 (Bearer identity:read)" })
  userinfo(@CurrentOAuthContext() oauth: OAuthAccessContext): OAuthUserInfoView {
    return this.oauthService.getUserInfo(oauth);
  }

  @Get("grants")
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "내가 권한을 허용한 인앱 목록 조회" })
  listMyGrants(@CurrentPrincipal() principal: AuthPrincipal): Promise<OAuthGrantView[]> {
    return this.oauthService.listMyGrants(principal);
  }

  @Delete("grants/:clientId")
  @HttpCode(204)
  @UseGuards(AuthGuard)
  @ApiOperation({ summary: "특정 인앱의 권한 연결 해제 및 토큰 무효화" })
  revokeMyGrant(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("clientId") clientId: string,
  ): Promise<void> {
    return this.oauthService.revokeMyGrant(principal, clientId);
  }
}
