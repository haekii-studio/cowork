import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";

/**
 * 단일 패키지 플러그인에 소속된 원격 MCP 서버 설정과 도구 토큰 캐시 상태를 관리하는 도메인 모델입니다.
 */
export class PluginMcpServer {
  private static readonly SERVER_KEY_REGEX = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
  private static readonly HTTP_URL_REGEX = /^https?:\/\/\S+$/i;

  readonly id!: string;
  readonly pluginItemId!: string;
  readonly serverKey!: string;
  readonly title!: string;
  readonly transport!: PluginMcpTransport;
  readonly mcpUrl!: string;
  readonly headers!: Readonly<Record<string, string>>;
  readonly cachedToolCount!: number;
  readonly cachedToolsTokenEstimate!: number;
  readonly cachedTools!: ReadonlyArray<CachedMcpToolSummary>;
  readonly toolsSyncedAt!: Date | null;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;

  private constructor(data: EntityData<PluginMcpServer>) {
    Object.assign(this, {
      ...data,
      headers: Object.freeze({ ...data.headers }),
      cachedTools: Object.freeze(data.cachedTools.map((tool) => Object.freeze({ ...tool }))),
    });
  }

  static create(params: {
    id: string;
    pluginItemId: string;
    serverKey?: string;
    title: string;
    transport?: PluginMcpTransport;
    mcpUrl: string;
    headers?: Record<string, string>;
    now: Date;
  }): PluginMcpServer {
    const serverKey = (params.serverKey ?? "default").trim().toLowerCase();
    const title = params.title.trim();
    const mcpUrl = params.mcpUrl.trim();

    PluginMcpServer.assertValidConfig({ serverKey, title, mcpUrl });

    return new PluginMcpServer({
      id: params.id,
      pluginItemId: params.pluginItemId,
      serverKey,
      title,
      transport: params.transport ?? "http",
      mcpUrl,
      headers: { ...(params.headers ?? {}) },
      cachedToolCount: 0,
      cachedToolsTokenEstimate: 0,
      cachedTools: [],
      toolsSyncedAt: null,
      createdAt: params.now,
      updatedAt: params.now,
    });
  }

  static reconstitute(data: EntityData<PluginMcpServer>): PluginMcpServer {
    return new PluginMcpServer(data);
  }

  updateConfig(
    patch: {
      title?: string;
      transport?: PluginMcpTransport;
      mcpUrl?: string;
      headers?: Record<string, string>;
    },
    now: Date,
  ): void {
    const nextTitle = (patch.title ?? this.title).trim();
    const nextTransport = patch.transport ?? this.transport;
    const nextMcpUrl = (patch.mcpUrl ?? this.mcpUrl).trim();
    const nextHeaders = patch.headers !== undefined ? { ...patch.headers } : { ...this.headers };

    PluginMcpServer.assertValidConfig({
      serverKey: this.serverKey,
      title: nextTitle,
      mcpUrl: nextMcpUrl,
    });

    // 엔드포인트나 전송 방식이 바뀌면 기존 도구 캐시를 무효화해 다음 조회·호출 시 다시 집계하도록 합니다.
    const endpointChanged = nextMcpUrl !== this.mcpUrl || nextTransport !== this.transport;

    this.assign({
      title: nextTitle,
      transport: nextTransport,
      mcpUrl: nextMcpUrl,
      headers: Object.freeze(nextHeaders),
      ...(endpointChanged ? { toolsSyncedAt: null } : {}),
      updatedAt: now,
    });
  }

  applyToolsCache(
    snapshot: {
      toolCount: number;
      toolsTokenEstimate: number;
      tools: ReadonlyArray<CachedMcpToolSummary>;
      syncedAt: Date;
    },
    now: Date,
  ): void {
    const frozenTools = Object.freeze(
      snapshot.tools.map((tool) =>
        Object.freeze({
          name: tool.name,
          description: tool.description,
          tokenEstimate: Math.max(0, Math.floor(tool.tokenEstimate)),
        }),
      ),
    );

    this.assign({
      cachedToolCount: Math.max(0, Math.floor(snapshot.toolCount)),
      cachedToolsTokenEstimate: Math.max(0, Math.floor(snapshot.toolsTokenEstimate)),
      cachedTools: frozenTools,
      toolsSyncedAt: snapshot.syncedAt,
      updatedAt: now,
    });
  }

  private assign(patch: Partial<EntityData<PluginMcpServer>>): void {
    Object.assign(this, patch);
  }

  private static assertValidConfig(params: {
    serverKey: string;
    title: string;
    mcpUrl: string;
  }): void {
    if (
      !PluginMcpServer.SERVER_KEY_REGEX.test(params.serverKey) ||
      params.serverKey.length < 1 ||
      params.serverKey.length > 64
    ) {
      throw new DomainRuleViolation("MCP 서버 키 형식이 올바르지 않습니다.", [
        { field: "serverKey", message: "소문자 영숫자, 하이픈(-), 밑줄(_)만 허용됩니다." },
      ]);
    }
    if (!params.title) {
      throw new DomainRuleViolation("MCP 서버 제목은 비어 있을 수 없습니다.", [
        { field: "title", message: "제목을 입력하세요." },
      ]);
    }
    if (!PluginMcpServer.HTTP_URL_REGEX.test(params.mcpUrl)) {
      throw new DomainRuleViolation("원격 MCP URL 형식이 올바르지 않습니다.", [
        { field: "mcpUrl", message: "http:// 또는 https:// URL을 입력하세요." },
      ]);
    }
  }
}

export type PluginMcpTransport = "http" | "sse";

export interface CachedMcpToolSummary {
  name: string;
  description: string;
  tokenEstimate: number;
}
