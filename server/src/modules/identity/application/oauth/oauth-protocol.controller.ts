import { Controller, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { FastifyReply, FastifyRequest } from "fastify";
import { RateLimitGuard } from "../../../../shared/web";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import type {
  OAuthAuthorizationServerMetadataView,
  OAuthDynamicClientView,
  OAuthProtectedResourceMetadataView,
  OAuthTokenView,
} from "../identity.views";
import {
  OAuthDynamicClientRegisterRequest,
  OAuthRevokeRequest,
  OAuthTokenRequest,
} from "./oauth.requests";
import { OAuthService } from "./oauth.service";

/**
 * Remote MCP(Streamable HTTP) 클라이언트를 위한 표준 OAuth 2.1 프로토콜 엔드포인트입니다.
 * RFC 8414(Authorization Server Metadata), RFC 9728(Protected Resource Metadata),
 * RFC 7591(Dynamic Client Registration) 및 토큰 교환·폐기 경로를 제공합니다.
 */
@ApiTags("oauth-protocol")
@Controller()
export class OAuthProtocolController {
  constructor(@Inject(OAuthService) private readonly oauthService: OAuthService) {}

  @Get(".well-known/oauth-authorization-server")
  @ApiOperation({ summary: "RFC 8414 OAuth 2.1 인가 서버 메타데이터" })
  authorizationServerMetadata(): OAuthAuthorizationServerMetadataView {
    return this.oauthService.getAuthorizationServerMetadata();
  }

  @Get(".well-known/oauth-protected-resource")
  @ApiOperation({ summary: "RFC 9728 보호 리소스 메타데이터 (/mcp)" })
  protectedResourceMetadata(): OAuthProtectedResourceMetadataView {
    return this.oauthService.getProtectedResourceMetadata();
  }

  @Get(".well-known/oauth-protected-resource/mcp")
  @ApiOperation({ summary: "RFC 9728 보호 리소스 메타데이터 (/mcp 경로 별칭)" })
  protectedResourceMetadataMcp(): OAuthProtectedResourceMetadataView {
    return this.oauthService.getProtectedResourceMetadata();
  }

  @Post("oauth/register")
  @HttpCode(201)
  @UseGuards(RateLimitGuard)
  @RateLimitGuard.limit({ bucket: "oauth:register", max: 20, windowMs: 60_000 })
  @ApiOperation({ summary: "RFC 7591 OAuth 2.1 동적 클라이언트 등록 (DCR)" })
  registerClient(
    @ValidatedBody(OAuthDynamicClientRegisterRequest) body: OAuthDynamicClientRegisterRequest,
  ): Promise<OAuthDynamicClientView> {
    return this.oauthService.registerDynamicClient(body);
  }

  @Post("oauth/token")
  @HttpCode(200)
  @ApiOperation({ summary: "OAuth 2.1 PKCE 인가 코드·리프레시 토큰 교환 (JSON / Form 지원)" })
  async exchangeToken(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
    @ValidatedBody(OAuthTokenRequest) body: OAuthTokenRequest,
  ): Promise<OAuthTokenView> {
    reply.header("Cache-Control", "no-store");
    reply.header("Pragma", "no-cache");
    const basic = OAuthProtocolController.parseBasicAuth(req.headers.authorization);
    return this.oauthService.exchangeToken({
      ...body,
      client_id: body.client_id ?? basic?.clientId,
      client_secret: body.client_secret ?? basic?.clientSecret,
    });
  }

  @Post("oauth/revoke")
  @HttpCode(200)
  @ApiOperation({ summary: "OAuth 2.1 토큰 폐기 (RFC 7009)" })
  async revokeToken(@ValidatedBody(OAuthRevokeRequest) body: OAuthRevokeRequest): Promise<void> {
    await this.oauthService.revokeRawToken(body.token);
  }

  private static parseBasicAuth(
    header: string | string[] | undefined,
  ): { clientId: string; clientSecret: string } | null {
    const value = Array.isArray(header) ? header[0] : header;
    if (!value || !value.toLowerCase().startsWith("basic ")) {
      return null;
    }
    const decoded = Buffer.from(value.slice(6).trim(), "base64").toString("utf8");
    const sepIndex = decoded.indexOf(":");
    if (sepIndex < 0) return null;
    try {
      return {
        clientId: decodeURIComponent(decoded.slice(0, sepIndex)),
        clientSecret: decodeURIComponent(decoded.slice(sepIndex + 1)),
      };
    } catch {
      return null;
    }
  }
}
