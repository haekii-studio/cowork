import { describe, expect, it } from "vitest";
import { LlmModelDiscoveryClient } from "../src/modules/assistant/infrastructure/llm-model-discovery.client";
import { ChatRoom } from "../src/modules/messaging/domain/room/chat-room";
import { DomainRuleViolation } from "../src/shared/domain/domain-rule-violation";

const NOW = new Date("2026-12-27T06:00:00.000Z");

describe("LlmModelDiscoveryClient: 프로바이더별 동적 모델 목록 조회", () => {
  const client = new LlmModelDiscoveryClient();

  it("Google Gemini API에서 generateContent 지원 채팅 모델만 필터링하고 접두사를 제거한다", async () => {
    const models = await client.discoverModels({
      providerType: "google",
      apiKey: "test-google-key",
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            models: [
              {
                name: "models/gemini-2.5-pro",
                displayName: "Gemini 2.5 Pro",
                supportedGenerationMethods: ["generateContent"],
              },
              {
                name: "models/gemini-3.5-flash",
                displayName: "Gemini 3.5 Flash",
                supportedGenerationMethods: ["generateContent"],
              },
              {
                name: "models/text-embedding-004",
                displayName: "Text Embedding",
                supportedGenerationMethods: ["embedContent"],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )) as unknown as typeof fetch,
    });

    expect(models.map((m) => m.id)).toEqual(["gemini-3.5-flash", "gemini-2.5-pro"]);
    expect(models[0]?.label).toContain("Gemini 3.5 Flash");
  });

  it("OpenAI API에서 비채팅(embedding/whisper/tts) 모델을 제외하고 반환한다", async () => {
    const models = await client.discoverModels({
      providerType: "openai",
      apiKey: "test-openai-key",
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            data: [
              { id: "gpt-4.1-mini", owned_by: "openai" },
              { id: "text-embedding-3-small", owned_by: "openai" },
              { id: "whisper-1", owned_by: "openai" },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )) as unknown as typeof fetch,
    });

    expect(models.map((m) => m.id)).toEqual(["gpt-4.1-mini"]);
  });

  it("Anthropic 및 OpenAI 호환 API에서 모델 목록을 조회하고 메타데이터 IP는 차단한다", async () => {
    const anthropicModels = await client.discoverModels({
      providerType: "anthropic",
      apiKey: "test-anthropic-key",
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            data: [{ id: "claude-sonnet-4-5", display_name: "Claude Sonnet 4.5" }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )) as unknown as typeof fetch,
    });
    expect(anthropicModels).toEqual([
      { id: "claude-sonnet-4-5", label: "Claude Sonnet 4.5 (claude-sonnet-4-5)", ownedBy: "anthropic" },
    ]);

    await expect(
      client.discoverModels({
        providerType: "openai_compatible",
        apiKey: "test-key",
        baseUrl: "http://169.254.169.254/latest/meta-data",
      }),
    ).rejects.toThrow(/메타데이터/);
  });

  it("HTTP 오류 메시지에 API 키 원문을 노출하지 않는다", async () => {
    await expect(
      client.discoverModels({
        providerType: "google",
        apiKey: "SECRET-KEY-SHOULD-NOT-LEAK",
        fetchFn: (async () => new Response("Unauthorized", { status: 403 })) as unknown as typeof fetch,
      }),
    ).rejects.toSatisfy((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      return msg.includes("403") && !msg.includes("SECRET-KEY-SHOULD-NOT-LEAK");
    });
  });
});

describe("ChatRoom 기본 채널(# 일반) 보호 정책", () => {
  it("기본 채널은 이름 변경은 허용하지만 보관/삭제는 차단한다", () => {
    const general = ChatRoom.createDefaultChannel({
      id: "00000000-0000-4000-8000-000000000001",
      createdByUserId: "00000000-0000-4000-8000-000000000002",
      now: NOW,
    });
    expect(general.name).toBe("일반");
    expect(general.isDefaultChannel()).toBe(true);

    general.updateInfo({ name: "라운지", now: NOW });
    expect(general.name).toBe("라운지");
    expect(general.isDefaultChannel()).toBe(true);

    expect(() => general.archive(NOW)).toThrow(DomainRuleViolation);
  });
});
