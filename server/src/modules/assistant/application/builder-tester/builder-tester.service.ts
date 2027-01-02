import { Inject, Injectable } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { estimateMcpToolTokens } from "../../../../shared/domain/token-estimate";
import { BusinessException } from "../../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../../shared/error/error-code";
import { AUDIT_FACADE_TOKEN, type AuditFacade } from "../../../audit";
import {
  CATALOG_FACADE_TOKEN,
  type CatalogFacade,
  type CatalogItemType,
} from "../../../catalog";
import type { AuthPrincipal } from "../../../identity";
import type { AgentRuntimeTool } from "../../domain/agent-runtime.port";
import {
  EXTERNAL_MCP_CLIENT_PORT,
  type ExternalMcpClientPort,
} from "../../domain/external-mcp-client.port";
import { McpToolSafetyPolicy } from "../../domain/mcp-tool-safety.policy";
import { AssistantErrorCode } from "../assistant.error-code";
import { AssistantToolBuilder } from "../chat/assistant-tool.builder";
import type { TestBuilderToolRequest } from "./builder-tester.requests";
import type {
  BuilderPluginToolsView,
  BuilderPluginToolView,
  BuilderToolTestResultView,
} from "./builder-tester.views";

/**
 * 빌더 연결 테스터에서 Fellow 내장 읽기 전용 도구('_fellow', 하위 호환 '_cowork')와 원격 MCP 플러그인 도구를
 * 탐색·실행하고 권한 검증, 시크릿 마스킹, 감사 로그를 일관되게 처리합니다.
 */
@Injectable()
export class BuilderTesterService {
  private static readonly CORE_SLUG = "_fellow";
  private static readonly LEGACY_CORE_SLUGS = new Set(["_cowork"]);
  private static readonly CORE_TITLE = "Fellow 코어 (읽기 전용)";
  private static readonly CORE_ENDPOINT = "/mcp";
  private static readonly CORE_THREAD_ID = "builder-tester";
  private static readonly EXCLUDED_CORE_TOOLS = new Set(["memory_save"]);
  private static readonly EXECUTION_TIMEOUT_MS = 10_000;

  constructor(
    @Inject(CATALOG_FACADE_TOKEN) private readonly catalog: CatalogFacade,
    @Inject(EXTERNAL_MCP_CLIENT_PORT) private readonly mcpClient: ExternalMcpClientPort,
    @Inject(AssistantToolBuilder) private readonly toolBuilder: AssistantToolBuilder,
    @Inject(AUDIT_FACADE_TOKEN) private readonly audit: AuditFacade,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
  ) {}

  async listTools(
    principal: AuthPrincipal,
    slug: string,
    itemType?: CatalogItemType,
  ): Promise<BuilderPluginToolsView> {
    const normalizedSlug = slug.trim().toLowerCase();
    const canExecuteWrite = BuilderTesterService.canExecuteWrite(principal);

    if (
      normalizedSlug === BuilderTesterService.CORE_SLUG ||
      BuilderTesterService.LEGACY_CORE_SLUGS.has(normalizedSlug)
    ) {
      const coreTools = this.buildReadOnlyCoreTools(principal);
      return {
        pluginSlug: BuilderTesterService.CORE_SLUG,
        canonicalKey: "core.fellow",
        itemType: "core",
        title: BuilderTesterService.CORE_TITLE,
        transport: "core",
        endpointUrl: BuilderTesterService.CORE_ENDPOINT,
        connected: true,
        canExecuteWrite,
        warnings: [],
        tools: coreTools.map((tool) => BuilderTesterService.toCoreToolView(tool)),
      };
    }

    const plugin = await this.catalog.resolvePluginBySlug(normalizedSlug, itemType);
    if (!plugin) {
      throw new BusinessException(AssistantErrorCode.EQUIPMENT_NOT_FOUND);
    }

    if (!plugin.mcpUrl) {
      return {
        pluginSlug: plugin.slug,
        canonicalKey: plugin.canonicalKey,
        itemType: plugin.itemType,
        title: plugin.title,
        transport: "none",
        endpointUrl: null,
        connected: false,
        canExecuteWrite,
        warnings: [
          "이 플러그인은 원격 MCP 엔드포인트(mcpUrl)를 노출하지 않습니다. MCP 서버가 연결된 플러그인이나 내장 '_fellow' 도구를 선택해 테스트하세요.",
        ],
        tools: [],
      };
    }

    const transport = plugin.mcpTransport ?? "http";
    const session = await this.mcpClient.connect([
      {
        canonicalKey: plugin.canonicalKey,
        title: plugin.title,
        transport,
        url: plugin.mcpUrl,
        headers: plugin.mcpHeaders,
        // 도구 탐색 단계에서는 읽기·쓰기 도구를 모두 보여주고, 실행 권한은 testTool에서 별도로 검증합니다.
        permissionMode: "auto_allow",
      },
    ]);

    try {
      const warnings = session.warnings.map((w) => w.reason);
      if (warnings.length === 0 && typeof this.catalog.updatePluginMcpToolsCache === "function") {
        const cachedTools = session.tools.map((tool) => {
          const toolName = tool.rawName ?? tool.name;
          return {
            name: toolName,
            description: tool.description,
            tokenEstimate: estimateMcpToolTokens({
              name: toolName,
              description: tool.description,
              inputJsonSchema: tool.inputJsonSchema,
            }),
          };
        });
        const totalTokens = cachedTools.reduce((sum, tool) => sum + tool.tokenEstimate, 0);
        try {
          await this.catalog.updatePluginMcpToolsCache(plugin.id, "default", {
            toolCount: cachedTools.length,
            toolsTokenEstimate: totalTokens,
            tools: cachedTools,
            syncedAt: this.clock.now(),
          });
        } catch {
          // 캐시 저장 실패는 도구 탐색 응답을 중단시키지 않도록 격리합니다.
        }
      }
      return {
        pluginSlug: plugin.slug,
        canonicalKey: plugin.canonicalKey,
        itemType: plugin.itemType,
        title: plugin.title,
        transport,
        endpointUrl: plugin.mcpUrl,
        connected: warnings.length === 0,
        canExecuteWrite,
        warnings,
        tools: session.tools.map((tool) => BuilderTesterService.toMcpToolView(tool)),
      };
    } finally {
      await session.close();
    }
  }

  async testTool(
    principal: AuthPrincipal,
    slug: string,
    body: TestBuilderToolRequest,
  ): Promise<BuilderToolTestResultView> {
    const normalizedSlug = slug.trim().toLowerCase();
    const args = body.args ?? {};

    if (
      normalizedSlug === BuilderTesterService.CORE_SLUG ||
      BuilderTesterService.LEGACY_CORE_SLUGS.has(normalizedSlug)
    ) {
      const coreTools = this.buildReadOnlyCoreTools(principal);
      const matched = coreTools.find((t) => t.name === body.toolName);
      if (!matched) {
        throw new BusinessException(
          AssistantErrorCode.EQUIPMENT_NOT_FOUND,
          `요청한 코어 도구('${body.toolName}')를 찾을 수 없습니다.`,
        );
      }

      return this.executeAndAudit({
        principal,
        pluginSlug: BuilderTesterService.CORE_SLUG,
        targetId: "core",
        toolName: matched.name,
        isWrite: false,
        args,
        execute: () => matched.execute(args),
      });
    }

    const plugin = await this.catalog.resolvePluginBySlug(normalizedSlug, body.itemType);
    if (!plugin) {
      throw new BusinessException(AssistantErrorCode.EQUIPMENT_NOT_FOUND);
    }
    if (!plugin.mcpUrl) {
      throw new BusinessException(
        AssistantErrorCode.EQUIPMENT_UNSUPPORTED,
        "이 플러그인은 원격 MCP 엔드포인트를 제공하지 않아 도구 테스트를 실행할 수 없습니다.",
      );
    }

    const transport = plugin.mcpTransport ?? "http";
    const session = await this.mcpClient.connect([
      {
        canonicalKey: plugin.canonicalKey,
        title: plugin.title,
        transport,
        url: plugin.mcpUrl,
        headers: plugin.mcpHeaders,
        permissionMode: "auto_allow",
      },
    ]);

    try {
      const matched = session.tools.find(
        (t) => t.name === body.toolName || (t.rawName !== undefined && t.rawName === body.toolName),
      );
      if (!matched) {
        if (session.tools.length === 0 && session.warnings.length > 0) {
          const errorMessage = session.warnings.map((w) => w.reason).join(" / ");
          const executedAt = this.clock.now().toISOString();
          await this.recordAudit({
            principal,
            pluginSlug: plugin.slug,
            targetId: plugin.id,
            toolName: body.toolName,
            isWrite: false,
            ok: false,
            latencyMs: 0,
          });
          return {
            ok: false,
            statusCode: 502,
            statusText: "Bad Gateway",
            latencyMs: 0,
            pluginSlug: plugin.slug,
            toolName: body.toolName,
            isWrite: false,
            output: null,
            error: errorMessage,
            executedAt,
          };
        }
        throw new BusinessException(
          AssistantErrorCode.EQUIPMENT_NOT_FOUND,
          `요청한 도구('${body.toolName}')를 찾을 수 없습니다.`,
        );
      }

      const rawName = matched.rawName ?? matched.name;
      const isWrite = matched.isWrite ?? McpToolSafetyPolicy.isWriteTool(rawName, matched.description);
      if (isWrite && !BuilderTesterService.canExecuteWrite(principal)) {
        throw new BusinessException(
          CommonErrorCode.FORBIDDEN,
          "쓰기 도구의 연결 테스트는 관리자(apps.approve 또는 agents.manage) 권한이 필요합니다.",
        );
      }

      return await this.executeAndAudit({
        principal,
        pluginSlug: plugin.slug,
        targetId: plugin.id,
        toolName: matched.name,
        isWrite,
        args,
        execute: () => matched.execute(args),
      });
    } finally {
      await session.close();
    }
  }

  private buildReadOnlyCoreTools(principal: AuthPrincipal): AgentRuntimeTool[] {
    return this.toolBuilder
      .buildCoreTools({
        principal,
        threadId: BuilderTesterService.CORE_THREAD_ID,
        includeWriteApprovalTools: false,
        onApprovalCreated: () => undefined,
      })
      .filter((tool) => !BuilderTesterService.EXCLUDED_CORE_TOOLS.has(tool.name));
  }

  private async executeAndAudit(params: {
    principal: AuthPrincipal;
    pluginSlug: string;
    targetId: string;
    toolName: string;
    isWrite: boolean;
    args: Record<string, unknown>;
    execute: () => Promise<unknown>;
  }): Promise<BuilderToolTestResultView> {
    const startedAt = performance.now();
    let result: BuilderToolTestResultView;

    try {
      const rawOutput = await BuilderTesterService.withTimeout(
        params.execute(),
        BuilderTesterService.EXECUTION_TIMEOUT_MS,
      );
      const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));
      const redacted = McpToolSafetyPolicy.redactSecrets(rawOutput);
      const output = McpToolSafetyPolicy.capOutputSize(redacted);

      result = {
        ok: true,
        statusCode: 200,
        statusText: "OK",
        latencyMs,
        pluginSlug: params.pluginSlug,
        toolName: params.toolName,
        isWrite: params.isWrite,
        output,
        error: null,
        executedAt: this.clock.now().toISOString(),
      };
    } catch (err) {
      const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));
      const isTimeout = err instanceof Error && err.name === "BuilderToolTimeoutError";
      const errorMessage = err instanceof Error ? err.message : "도구 실행 중 오류가 발생했습니다.";

      result = {
        ok: false,
        statusCode: isTimeout ? 504 : 502,
        statusText: isTimeout ? "Gateway Timeout" : "Bad Gateway",
        latencyMs,
        pluginSlug: params.pluginSlug,
        toolName: params.toolName,
        isWrite: params.isWrite,
        output: null,
        error: errorMessage,
        executedAt: this.clock.now().toISOString(),
      };
    }

    await this.recordAudit({
      principal: params.principal,
      pluginSlug: params.pluginSlug,
      targetId: params.targetId,
      toolName: params.toolName,
      isWrite: params.isWrite,
      ok: result.ok,
      latencyMs: result.latencyMs,
    });

    return result;
  }

  private async recordAudit(params: {
    principal: AuthPrincipal;
    pluginSlug: string;
    targetId: string;
    toolName: string;
    isWrite: boolean;
    ok: boolean;
    latencyMs: number;
  }): Promise<void> {
    const metadata = McpToolSafetyPolicy.redactSecrets({
      toolName: params.toolName,
      isWrite: params.isWrite,
      ok: params.ok,
      latencyMs: params.latencyMs,
    }) as Record<string, unknown>;

    await this.audit.record({
      actorUserId: params.principal.userId,
      appSlug: params.pluginSlug,
      action: "builder.tool_tested",
      targetType: "plugin",
      targetId: params.targetId,
      metadata,
    });
  }

  private static canExecuteWrite(principal: AuthPrincipal): boolean {
    if (principal.role === "owner" || principal.role === "admin") {
      return true;
    }
    const permissions = principal.permissions ?? [];
    return permissions.includes("apps.approve") || permissions.includes("agents.manage");
  }

  private static toCoreToolView(tool: AgentRuntimeTool): BuilderPluginToolView {
    return {
      name: tool.name,
      rawName: tool.name,
      description: tool.description,
      isWrite: false,
      inputJsonSchema: tool.inputJsonSchema,
      sampleArgs: McpToolSafetyPolicy.buildSampleArgs(tool.inputJsonSchema),
    };
  }

  private static toMcpToolView(tool: AgentRuntimeTool): BuilderPluginToolView {
    const rawName = tool.rawName ?? tool.name;
    return {
      name: tool.name,
      rawName,
      description: tool.description,
      isWrite: tool.isWrite ?? McpToolSafetyPolicy.isWriteTool(rawName, tool.description),
      inputJsonSchema: tool.inputJsonSchema,
      sampleArgs: McpToolSafetyPolicy.buildSampleArgs(tool.inputJsonSchema),
    };
  }

  private static withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        const timeoutErr = new Error(`도구 실행 시간이 초과되었습니다 (${ms / 1000}초).`);
        timeoutErr.name = "BuilderToolTimeoutError";
        reject(timeoutErr);
      }, ms);
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (err: unknown) => {
          clearTimeout(timer);
          reject(err);
        },
      );
    });
  }
}
