import { describe, expect, it } from "vitest";
import { DomainRuleViolation } from "../src/shared/domain/domain-rule-violation";
import { decryptSecret, encryptSecret, maskSecretHint } from "../src/shared/security/secret-box";
import { ContextBudgetPolicy } from "../src/modules/assistant/domain/context-budget.policy";
import { AssistantMemory } from "../src/modules/assistant/domain/memory/assistant-memory";
import { LlmProvider } from "../src/modules/assistant/domain/provider/llm-provider";
import { AssistantApproval } from "../src/modules/assistant/domain/thread/assistant-approval";
import { AiSdkMcpClient } from "../src/modules/assistant/infrastructure/ai-sdk-mcp.client";

describe("AES-256-GCM SecretBox 암호화 및 키 힌트", () => {
  const master = "test-master-secret-at-least-32-bytes-long";

  it("평문을 암호화·복호화하고 변조된 암호문은 거부한다", () => {
    const sampleKey = ["sk", "test", "1234567890abcdef"].join("-");
    const encrypted = encryptSecret(sampleKey, master);
    expect(encrypted).not.toContain(sampleKey);
    expect(decryptSecret(encrypted, master)).toBe(sampleKey);
    expect(maskSecretHint(sampleKey)).toBe("sk-t...cdef");

    const parts = encrypted.split(".");
    const first = parts[3]![0]!;
    parts[3] = `${first === "A" ? "B" : "A"}${parts[3]!.slice(1)}`;
    expect(() => decryptSecret(parts.join("."), master)).toThrow();
  });
});

describe("assistant 도메인 정책 및 4층 컨텍스트 예산", () => {
  const now = new Date("2026-12-17T09:00:00Z");

  it("OpenAI 호환 프로바이더는 베이스 URL을 필수로 요구한다", () => {
    expect(() =>
      LlmProvider.create({
        id: "00000000-0000-4000-8000-000000000501",
        name: "로컬 Ollama",
        providerType: "openai_compatible",
        defaultModel: "qwen2.5:14b",
        apiKeyEncrypted: "v1.a.b.c",
        apiKeyHint: "olla...ocal",
        createdBy: null,
        now,
      }),
    ).toThrow(DomainRuleViolation);

    const valid = LlmProvider.create({
      id: "00000000-0000-4000-8000-000000000502",
      name: "로컬 Ollama",
      providerType: "openai_compatible",
      baseUrl: "http://127.0.0.1:11434/v1/",
      defaultModel: "qwen2.5:14b",
      apiKeyEncrypted: "v1.a.b.c",
      apiKeyHint: "olla...ocal",
      createdBy: null,
      now,
    });
    expect(valid.baseUrl).toBe("http://127.0.0.1:11434/v1");
  });

  it("개인 장기 기억은 소유 사용자 본인에게만 접근을 허용한다", () => {
    const memory = AssistantMemory.createPersonal({
      id: "00000000-0000-4000-8000-000000000510",
      ownerUserId: "user-a",
      category: "preference",
      content: "코드 리뷰 요약은 체크리스트 표 형식을 선호한다.",
      importance: 4,
      now,
    });

    expect(memory.canBeAccessedBy("user-a")).toBe(true);
    expect(memory.canBeAccessedBy("user-b")).toBe(false);

    memory.softDelete(now);
    expect(memory.canBeAccessedBy("user-a")).toBe(false);
  });

  it("승인 카드는 1회만 결정할 수 있으며 중복 승인·거절을 차단한다", () => {
    const approval = AssistantApproval.createPending({
      id: "00000000-0000-4000-8000-000000000520",
      ownerUserId: "user-a",
      threadId: "thread-1",
      toolName: "ontology_propose_change",
      title: "온톨로지 초안 제안",
      summary: "product.sample-app 소유자 갱신",
      toolArgs: { entityKey: "product.sample-app" },
      now,
    });

    approval.markExecuted("리비전 #2 생성", now);
    expect(approval.status).toBe("executed");
    expect(() => approval.markRejected("취소", now)).toThrow(DomainRuleViolation);
  });

  it("4층 컨텍스트 정책이 장착 스킬 목록·기억·최근 창 압축·긴 도구 출력 축약을 수행한다", () => {
    const instructions = ContextBudgetPolicy.buildInstructions({
      assistantName: "Fellow 개인 비서",
      userDisplayName: "개발자",
      userRole: "member",
      customInstructions: "답변은 bullet 중심으로 정리해 주세요.",
      equippedSkills: [
        {
          canonicalKey: "skill.sample-repo-check",
          slug: "sample-repo-check",
          title: "샘플 저장소 점검",
          description: "PR 전 시크릿 유출과 정책을 점검합니다.",
        },
      ],
      equippedMcpSummaries: [],
      equippedApps: [
        {
          canonicalKey: "app.haekiiui",
          slug: "haekiiui",
          title: "해키스튜디오 UI",
          description: "해키스튜디오 디자인시스템",
          launchUrl: "https://ui.haekii.org/",
        },
      ],
      memories: [{ category: "workflow", importance: 5, content: "NestJS 백엔드를 담당한다." }],
      relevantOntology: [
        {
          entityKey: "product.sample-app",
          title: "Sample App",
          summary: "샘플 제품",
          status: "verified",
        },
      ],
      rollingSummary: "- 사용자: 이전 배포 이력 확인",
    });

    expect(instructions).toContain("skill.sample-repo-check");
    expect(instructions).toContain("app.haekiiui");
    expect(instructions).toContain("https://ui.haekii.org/");
    expect(instructions).toContain("인앱 화면 플러그인");
    expect(instructions).not.toContain("화면 전용");
    expect(instructions).toContain("NestJS 백엔드를 담당한다.");
    expect(instructions).toContain("product.sample-app");
    expect(instructions).toContain("이전 배포 이력 확인");

    const messages = Array.from({ length: 16 }, (_, idx) => ({
      seq: idx + 1,
      role: (idx % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      content: `메시지 번호 ${idx + 1}`,
    }));
    const window = ContextBudgetPolicy.selectHistoryWindow(messages, "", 0);
    expect(window.recentMessages).toHaveLength(12);
    expect(window.summaryUpdated).toBe(true);
    expect(window.nextSummarizedUntilSeq).toBe(4);
    expect(window.nextSummary).toContain("메시지 번호 1");

    const longOutput = "A".repeat(4000);
    const compacted = ContextBudgetPolicy.compactToolOutput(longOutput, 500);
    expect(compacted.length).toBeLessThan(560);
    expect(compacted).toContain("중간 생략");
  });

  it("원격 MCP 클라이언트가 내부 메타데이터·사설 IP 대상 연결을 SSRF 차단한다", async () => {
    const client = new AiSdkMcpClient();
    const session = await client.connect([
      {
        canonicalKey: "mcp.internal-bad",
        title: "내부 메타데이터",
        transport: "http",
        url: "http://169.254.169.254/latest/meta-data/",
      },
      {
        canonicalKey: "mcp.loopback-bad",
        title: "로컬 루프백",
        transport: "sse",
        url: "http://127.0.0.1:8080/sse",
      },
    ]);

    expect(session.tools).toHaveLength(0);
    expect(session.warnings).toHaveLength(2);
    expect(session.warnings[0]?.reason).toContain("SSRF");
    await session.close();
  });
});
