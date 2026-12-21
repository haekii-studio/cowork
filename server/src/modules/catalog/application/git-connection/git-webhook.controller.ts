import { Body, Controller, Headers, HttpCode, Inject, Param, Post, Req } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { FastifyRequest } from "fastify";
import { GitConnectionService } from "./git-connection.service";
import type { WebhookHandleResultView } from "./git-connection.views";

@ApiTags("git-webhooks")
@Controller("api/v1/webhooks/git")
export class GitWebhookController {
  constructor(
    @Inject(GitConnectionService) private readonly service: GitConnectionService,
  ) {}

  @Post(":connectionId")
  @HttpCode(200)
  @ApiOperation({ summary: "GitHub · GitLab · Gitea 푸시 웹훅 수신 (HMAC 서명 검증)" })
  receive(
    @Param("connectionId") connectionId: string,
    @Headers() headers: Record<string, string | undefined>,
    @Body() body: Record<string, unknown>,
    @Req() req: FastifyRequest & { rawBody?: Buffer },
  ): Promise<WebhookHandleResultView> {
    const rawBody =
      req.rawBody instanceof Buffer
        ? req.rawBody.toString("utf8")
        : JSON.stringify(body ?? {});
    return this.service.handleWebhook({
      connectionId,
      headers,
      rawBody,
      payload: body && typeof body === "object" ? body : {},
    });
  }
}
