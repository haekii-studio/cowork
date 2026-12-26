import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { FixedClock } from "../src/shared/domain/clock";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import * as ssrfGuard from "../src/shared/security/ssrf-guard";
import type { AssistantQuery } from "../src/modules/assistant/application/assistant.query";
import { AssistantToolBuilder } from "../src/modules/assistant/application/chat/assistant-tool.builder";
import { AssistantService } from "../src/modules/assistant/application/chat/assistant.service";
import type {
  AgentRuntimePort,
  AgentStreamEvent,
} from "../src/modules/assistant/domain/agent-runtime.port";
import type { AssistantRepository } from "../src/modules/assistant/domain/assistant.repository";
import type { ExternalMcpClientPort } from "../src/modules/assistant/domain/external-mcp-client.port";
import { AssistantProfile } from "../src/modules/assistant/domain/profile/assistant-profile";
import type { LlmProviderRepository } from "../src/modules/assistant/domain/provider/llm-provider.repository";
import { ExternalAcpAgentRuntime } from "../src/modules/assistant/infrastructure/external-acp-agent.runtime";
import { RoutingAgentRuntime } from "../src/modules/assistant/infrastructure/routing-agent.runtime";
import type { VercelAiAgentRuntime } from "../src/modules/assistant/infrastructure/vercel-ai-agent.runtime";
import type { CatalogFacade } from "../src/modules/catalog";
import type { FeedFacade } from "../src/modules/feed";
import type { OntologyFacade } from "../src/modules/ontology";

const NOW = new Date("2026-12-26T05:00:00.000Z");

describe("Phase 3 (C): AgentRuntimePort 외부 ACP 워커 어댑터 · 라우터 계약 테스트", () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === "/sse") {
        res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
        res.write(
          `data: ${JSON.stringify({
            type: "tool-call",
            callId: "c1",
            toolName: "ontology_search",
            source: "core",
            args: { q: "배포" },
          })}\n\n`,
        );
        res.write(
          `data: ${JSON.stringify({
            type: "tool-result",
            callId: "c1",
            toolName: "ontology_search",
            source: "core",
            resultPreview: "product.coop",
            status: "ok",
          })}\n\n`,
        );
        res.write(`data: ${JSON.stringify({ type: "text-delta", text: "외부 워커 " })}\n\n`);
        res.write(`data: ${JSON.stringify({ type: "text-delta", text: "응답 완료" })}\n\n`);
        res.write(
          `data: ${JSON.stringify({
            type: "finish",
            finishReason: "stop",
            usage: { inputTokens: 120, outputTokens: 30 },
          })}\n\n`,
        );
        res.end();
        return;
      }

      if (req.url === "/json") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            text: "단일 JSON 응답",
            finishReason: "stop",
            usage: { inputTokens: 50, outputTokens: 10 },
          }),
        );
        return;
      }

      if (req.url === "/sse-error") {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write(`data: ${JSON.stringify({ type: "error", message: "워커 샌드박스 실패" })}\n\n`);
        res.end();
        return;
      }

      if (req.url === "/slow") {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        const timer = setTimeout(() => res.end(), 5_000);
        req.on("close", () => clearTimeout(timer));
        return;
      }

      res.writeHead(500, { "Content-Type": "text/plain" });
      res.end("worker crashed");
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  async function collect(iter: AsyncIterable<AgentStreamEvent>): Promise<AgentStreamEvent[]> {
    const out: AgentStreamEvent[] = [];
    for await (const ev of iter) out.push(ev);
    return out;
  }

  it("ExternalAcpAgentRuntime은 SSRF 대상 차단, SSE 스트림, JSON 폴백, 오류 전파, URL 검증, 취소를 처리한다", async () => {
    const runtime = new ExternalAcpAgentRuntime();

    // 모킹 전에는 루프백·메타데이터·비HTTP 프로토콜을 기본 차단해야 합니다.
    await expect(
      collect(
        runtime.streamTurn({
          llm: null,
          externalWorker: { engine: "custom_acp", endpoint: `${baseUrl}/sse` },
          instructions: "테스트 지침",
          messages: [{ role: "user", content: "안녕" }],
          tools: [],
        }),
      ),
    ).rejects.toThrow("허용되지 않습니다");

    await expect(
      collect(
        runtime.streamTurn({
          llm: null,
          externalWorker: { engine: "custom_acp", endpoint: "file:///tmp/worker" },
          instructions: "",
          messages: [],
          tools: [],
        }),
      ),
    ).rejects.toThrow(/http 또는 https/i);

    const parseSpy = vi
      .spyOn(ssrfGuard, "parseAndValidatePublicUrl")
      .mockImplementation((raw: string) => new URL(raw));
    const dnsSpy = vi
      .spyOn(ssrfGuard, "assertPublicHttpTarget")
      .mockResolvedValue(undefined);

    try {
      const sseEvents = await collect(
        runtime.streamTurn({
          llm: null,
          externalWorker: { engine: "custom_acp", endpoint: `${baseUrl}/sse` },
          instructions: "테스트 지침",
          messages: [{ role: "user", content: "안녕" }],
          tools: [],
        }),
      );
      expect(sseEvents.map((e) => e.type)).toEqual([
        "tool-call",
        "tool-result",
        "text-delta",
        "text-delta",
        "finish",
      ]);
      const finish = sseEvents[4] as Extract<AgentStreamEvent, { type: "finish" }>;
      expect(finish.usage).toEqual({ inputTokens: 120, outputTokens: 30 });

      const jsonEvents = await collect(
        runtime.streamTurn({
          llm: null,
          externalWorker: { engine: "codex", endpoint: `${baseUrl}/json` },
          instructions: "지침",
          messages: [{ role: "user", content: "안녕" }],
          tools: [],
        }),
      );
      expect(jsonEvents).toHaveLength(2);
      expect(jsonEvents[0]).toEqual({ type: "text-delta", text: "단일 JSON 응답" });

      await expect(
        collect(
          runtime.streamTurn({
            llm: null,
            externalWorker: { engine: "custom_acp", endpoint: `${baseUrl}/fail` },
            instructions: "",
            messages: [],
            tools: [],
          }),
        ),
      ).rejects.toThrow("HTTP 500");

      await expect(
        collect(
          runtime.streamTurn({
            llm: null,
            externalWorker: { engine: "custom_acp", endpoint: `${baseUrl}/sse-error` },
            instructions: "",
            messages: [],
            tools: [],
          }),
        ),
      ).rejects.toThrow("워커 샌드박스 실패");

      const controller = new AbortController();
      setTimeout(() => controller.abort(), 40);
      await expect(
        collect(
          runtime.streamTurn({
            llm: null,
            externalWorker: { engine: "custom_acp", endpoint: `${baseUrl}/slow` },
            instructions: "",
            messages: [],
            tools: [],
            abortSignal: controller.signal,
          }),
        ),
      ).rejects.toThrow();
    } finally {
      parseSpy.mockRestore();
      dnsSpy.mockRestore();
    }
  });

  it("RoutingAgentRuntime과 AssistantService는 LLM 키 없이도 custom_acp 워커 프로필을 실행한다", async () => {
    const parseSpy = vi
      .spyOn(ssrfGuard, "parseAndValidatePublicUrl")
      .mockImplementation((raw: string) => new URL(raw));
    const dnsSpy = vi
      .spyOn(ssrfGuard, "assertPublicHttpTarget")
      .mockResolvedValue(undefined);
    try {
      const acpRuntime = new ExternalAcpAgentRuntime();
      let builtinCalled = false;
      const builtinStub: AgentRuntimePort = {
        async *streamTurn(): AsyncIterable<AgentStreamEvent> {
          builtinCalled = true;
          yield { type: "text-delta", text: "builtin" };
          yield { type: "finish", finishReason: "stop" };
        },
      };
      const router = new RoutingAgentRuntime(
        builtinStub as unknown as VercelAiAgentRuntime,
        acpRuntime,
      );

      const builtinEvents = await collect(
        router.streamTurn({
          llm: { providerType: "openai", model: "gpt-4o-mini", apiKey: "k" },
          instructions: "",
          messages: [],
          tools: [],
        }),
      );
      expect(builtinCalled).toBe(true);
      expect(builtinEvents[0]).toEqual({ type: "text-delta", text: "builtin" });

      const userId = "00000000-0000-4000-8000-000000000a01";
      const acpBot = AssistantProfile.createBot({
        id: "00000000-0000-4000-8000-000000000b99",
        scope: "org",
        ownerUserId: userId,
        name: "ACP 워커",
        engine: "custom_acp",
        acpEndpoint: `${baseUrl}/sse`,
        now: NOW,
      });

      const tx: TxManager = {
        inWriteTx: (fn) => fn(),
        inReadTx: (fn) => fn(),
        current: () => ({}) as never,
      };
      const repo = {
        findProfileById: async () => acpBot,
        listEquipments: async () => [],
        listRoomMemories: async () => [],
        searchRoomMemories: async () => [],
        listMemoriesByProfile: async () => [],
        searchMemoriesByProfile: async () => [],
      } as unknown as AssistantRepository;
      const providerRepo = { listActive: async () => [] } as unknown as LlmProviderRepository;
      const mcpClient: ExternalMcpClientPort = {
        connect: async () => ({ tools: [], warnings: [], close: async () => undefined }),
      };
      const ontology = { searchEntities: async () => ({ items: [], nextCursor: null }) } as unknown as OntologyFacade;
      const clock = new FixedClock(NOW);
      const toolBuilder = new AssistantToolBuilder(
        ontology,
        {} as CatalogFacade,
        {} as FeedFacade,
        repo,
        tx,
        clock,
      );
      const service = new AssistantService(
        repo,
        {} as AssistantQuery,
        providerRepo,
        router,
        mcpClient,
        toolBuilder,
        ontology,
        {} as CatalogFacade,
        {} as FeedFacade,
        tx,
        clock,
      );

      const result = await service.runBotTurnForMessaging({
        botId: acpBot.id,
        actor: { userId, email: "alice@example.org", displayName: "Alice", role: "member" },
        messages: [{ role: "user", content: "테스트" }],
      });

      expect(result.text).toBe("외부 워커 응답 완료");
      expect(result.modelUsed).toBe("custom_acp/acp");
      expect(result.estimatedCostUsd).toBe(0);
      expect(result.inputTokens).toBe(120);
      expect(result.outputTokens).toBe(30);
      expect(result.toolCalls).toHaveLength(1);
    } finally {
      parseSpy.mockRestore();
      dnsSpy.mockRestore();
    }
  });
});
