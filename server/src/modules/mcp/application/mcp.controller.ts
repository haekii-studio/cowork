import { All, Controller, Get, Inject, Req, Res, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { FastifyReply, FastifyRequest } from "fastify";
import { getEnv } from "../../../shared/config/env";
import { BusinessException } from "../../../shared/error/business-exception";
import { getCurrentTraceId } from "../../../shared/web/trace-id.context";
import { ValidatedQuery } from "../../../shared/web/zod-validation";
import { AuthGuard, MCP_OAUTH_SCOPES, RequirePermissions } from "../../identity";
import { McpGuardService } from "./mcp-guard.service";
import { McpServerFactory } from "./mcp-server.factory";
import { McpAuditLogsQuery } from "./mcp.requests";
import type { McpAuditLogView } from "./mcp.views";

@ApiTags("mcp")
@Controller()
export class McpController {
  constructor(
    @Inject(McpGuardService) private readonly guardService: McpGuardService,
    @Inject(McpServerFactory) private readonly serverFactory: McpServerFactory,
  ) {}

  @All("mcp")
  @ApiOperation({
    summary: "외부 로컬 개발자 에이전트용 Streamable HTTP Remote MCP 엔드포인트",
  })
  async handleMcp(@Req() req: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    const started = Date.now();
    const query = req.query as Record<string, string | undefined>;
    let mcpContext;
    try {
      mcpContext = await this.guardService.authenticateAndBindRequest({
        authHeader: McpController.firstHeader(req.headers.authorization),
        queryProjectSlug: query.project,
        headerProjectSlug: McpController.firstHeader(
          req.headers["x-cowork-project"] ?? req.headers["x-den-project"],
        ),
        headerMarkerToken: McpController.firstHeader(
          req.headers["x-cowork-project-marker"] ?? req.headers["x-den-project-marker"],
        ),
      });
    } catch (err) {
      if (err instanceof BusinessException && err.errorCode.httpStatus === 401) {
        const publicUrl = getEnv().COWORK_PUBLIC_URL.replace(/\/+$/, "");
        reply.header(
          "WWW-Authenticate",
          `Bearer resource_metadata="${publicUrl}/.well-known/oauth-protected-resource", scope="${MCP_OAUTH_SCOPES.join(" ")}"`,
        );
      }
      throw err;
    }

    const bodyMethod =
      req.body && typeof req.body === "object" && "method" in (req.body as Record<string, unknown>)
        ? String((req.body as Record<string, unknown>).method)
        : req.method;

    const mcpServer = await this.serverFactory.createServerForRequest(mcpContext);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    const traceId = getCurrentTraceId();
    reply.raw.setHeader("X-Trace-Id", traceId);
    reply.hijack();

    try {
      await mcpServer.connect(transport);
      await transport.handleRequest(req.raw, reply.raw, req.body);

      if (bodyMethod === "initialize") {
        await this.guardService.safeAudit({
          userId: mcpContext.principal.userId,
          patId: mcpContext.principal.patId ?? null,
          projectSlug: mcpContext.boundProject?.project.slug ?? null,
          guardMode: mcpContext.boundProject ? mcpContext.boundProject.guardMode : "initialize_open",
          method: "initialize",
          targetName: null,
          status: "ok",
          latencyMs: Date.now() - started,
        });
      }
    } finally {
      await transport.close();
      await mcpServer.close();
    }
  }

  @Get("api/v1/mcp/audit-logs")
  @UseGuards(AuthGuard)
  @RequirePermissions("audit.read")
  @ApiOperation({ summary: "Remote MCP 호출·거절 감사 로그 조회 (관리자 전용)" })
  listAuditLogs(
    @ValidatedQuery(McpAuditLogsQuery) query: McpAuditLogsQuery,
  ): Promise<McpAuditLogView[]> {
    return this.guardService.listRecentAuditLogs(query.limit, query.project);
  }

  private static firstHeader(value: string | string[] | undefined): string | undefined {
    if (!value) return undefined;
    return Array.isArray(value) ? value[0] : value;
  }
}
