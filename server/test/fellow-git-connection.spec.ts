import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { DomainRuleViolation } from "../src/shared/domain/domain-rule-violation";
import { AppManifest } from "../src/modules/catalog/domain/app/app-manifest";
import {
  detectAppSecurityEscalation,
  extractWebhookPushInfo,
  parseFellowAppJson,
  verifyGitWebhookSignature,
} from "../src/modules/catalog/domain/git-connection/fellow-app-manifest.policy";
import { GitConnection } from "../src/modules/catalog/domain/git-connection/git-connection";

const FIXED_NOW = new Date("2026-12-21T03:00:00.000Z");

describe("Fellow 다중 Git 호스팅 도메인 및 보안 정책", () => {
  it("GitConnection은 baseUrl 변경 시 새 토큰 없이 기존 토큰 재사용을 차단한다(SSRF 자격증명 유출 방지)", () => {
    const conn = GitConnection.create({
      id: "conn-1",
      name: "사내 GitLab",
      provider: "gitlab",
      authMethod: "pat",
      baseUrl: "https://gitlab.example.com/api/v4/",
      allowPrivateNetwork: false,
      tokenEncrypted: "enc-old",
      tokenHint: "glpa...1234",
      webhookSecretEncrypted: "enc-wh",
      webhookSecretHint: "fellow...9999",
      createdBy: "user-1",
      now: FIXED_NOW,
    });

    expect(conn.baseUrl).toBe("https://gitlab.example.com");

    // 이름만 바꾸는 것은 허용
    conn.updateConfig({ name: "사내 GitLab 본부" }, FIXED_NOW);
    expect(conn.name).toBe("사내 GitLab 본부");

    // baseUrl을 바꾸면서 새 토큰을 제출하지 않으면 반드시 거부
    expect(() =>
      conn.updateConfig({ baseUrl: "https://attacker.example.org" }, FIXED_NOW),
    ).toThrow(DomainRuleViolation);

    // 새 토큰을 함께 제출하면 정상 갱신
    conn.updateConfig(
      {
        baseUrl: "https://gitlab-next.example.com",
        tokenEncrypted: "enc-new",
        tokenHint: "glpa...5678",
      },
      FIXED_NOW,
    );
    expect(conn.baseUrl).toBe("https://gitlab-next.example.com");
    expect(conn.tokenHint).toBe("glpa...5678");
  });

  it("GitHub App 인증 방식은 GitHub 외 호스팅에서 생성을 거부한다", () => {
    expect(() =>
      GitConnection.create({
        id: "conn-2",
        name: "잘못된 Gitea",
        provider: "gitea",
        authMethod: "github_app",
        baseUrl: "https://git.example.com",
        tokenEncrypted: "enc",
        tokenHint: "****",
        webhookSecretEncrypted: "enc-wh",
        webhookSecretHint: "****",
        createdBy: null,
        now: FIXED_NOW,
      }),
    ).toThrow(DomainRuleViolation);
  });

  it("fellow-app.json을 정규화하고 스코프 증가·Origin 변경 시 재승인 사유를 정확히 탐지한다", () => {
    const raw = JSON.stringify({
      schemaVersion: 1,
      slug: "acme-hr",
      title: "Acme HR",
      description: "근태·연차·전자결재 인앱",
      version: "1.2.0",
      launchUrl: "https://hr.example.com/app",
      adminUrl: "https://hr.example.com/admin",
      mcpUrl: "https://hr.example.com/mcp",
      authMode: "oauth",
      requestedScopes: ["identity:read", "notifications:write"],
      capabilities: ["ui", "mcp", "a2ui"],
      tags: ["HR", "Payroll"],
    });

    const parsed = parseFellowAppJson(raw, "fellow-app.json");
    expect(parsed.slug).toBe("acme-hr");
    expect(parsed.capabilities).toEqual(["ui", "mcp", "a2ui"]);
    expect(parsed.allowedOrigins).toEqual(["https://hr.example.com"]);
    expect(parsed.tags).toEqual(["hr", "payroll"]);

    const manifest = AppManifest.create({
      catalogItemId: "item-1",
      launchUrl: parsed.launchUrl,
      adminUrl: parsed.adminUrl,
      mcpUrl: parsed.mcpUrl,
      allowedOrigins: parsed.allowedOrigins,
      authMode: parsed.authMode,
      requestedScopes: parsed.requestedScopes,
      capabilities: parsed.capabilities,
      approvalStatus: "pending_install",
      now: FIXED_NOW,
    });

    // 미설치(pending_install) 상태에서는 일반 팀원 접근 차단, 관리자는 허용
    expect(manifest.isAccessibleTo("member", [])).toBe(false);
    expect(manifest.isAccessibleTo("admin", [])).toBe(true);

    // 설치 승인 후 일반 팀원 접근 가능
    manifest.approveInstallation(FIXED_NOW);
    expect(manifest.approvalStatus).toBe("approved");
    expect(manifest.isAccessibleTo("member", [])).toBe(true);

    // ADR-0021: 동일 도메인이라도 launchUrl 경로(path) 변경은 재승인 대상으로 탐지된다
    const launchPathChanged = parseFellowAppJson(
      JSON.stringify({
        ...JSON.parse(raw),
        launchUrl: "https://hr.example.com/v2/app",
      }),
      "fellow-app.json",
    );
    const launchPathReasons = detectAppSecurityEscalation(manifest, launchPathChanged);
    expect(launchPathReasons.length).toBe(1);
    expect(launchPathReasons[0]).toContain("launchUrl");

    // mcpUrl 경로 변경도 재승인 대상으로 탐지된다
    const mcpPathChanged = parseFellowAppJson(
      JSON.stringify({
        ...JSON.parse(raw),
        mcpUrl: "https://hr.example.com/v2/mcp",
      }),
      "fellow-app.json",
    );
    const mcpPathReasons = detectAppSecurityEscalation(manifest, mcpPathChanged);
    expect(mcpPathReasons.length).toBe(1);
    expect(mcpPathReasons[0]).toContain("mcpUrl");

    // 스코프 증가 + Origin 변경은 즉시 보안 승격으로 탐지
    const escalated = parseFellowAppJson(
      JSON.stringify({
        ...JSON.parse(raw),
        launchUrl: "https://evil-hr.example.net/app",
        requestedScopes: ["identity:read", "notifications:write", "files:write"],
      }),
      "fellow-app.json",
    );
    const reasons = detectAppSecurityEscalation(manifest, escalated);
    expect(reasons.length).toBeGreaterThanOrEqual(2);

    // 재승인 대기 중에도 기존 운영 launchUrl은 그대로 유지된다
    manifest.queueReapproval(
      {
        title: escalated.title,
        description: escalated.description,
        version: escalated.version,
        iconUrl: escalated.iconUrl,
        homepageUrl: escalated.homepageUrl,
        tags: escalated.tags,
        launchUrl: escalated.launchUrl,
        adminUrl: escalated.adminUrl,
        mcpUrl: escalated.mcpUrl,
        allowedOrigins: escalated.allowedOrigins,
        redirectUris: escalated.redirectUris,
        authMode: escalated.authMode,
        requestedScopes: escalated.requestedScopes,
        browserPermissions: escalated.browserPermissions,
        capabilities: escalated.capabilities,
        reasons,
        detectedCommit: "abc1234",
        detectedAt: FIXED_NOW.toISOString(),
      },
      FIXED_NOW,
    );
    expect(manifest.approvalStatus).toBe("pending_reapproval");
    expect(manifest.launchUrl).toBe("https://hr.example.com/app");

    // 관리자가 재승인하면 새 URL·스코프가 반영된다
    manifest.approvePendingUpdate(FIXED_NOW);
    expect(manifest.approvalStatus).toBe("approved");
    expect(manifest.launchUrl).toBe("https://evil-hr.example.net/app");
    expect(manifest.requestedScopes).toContain("files:write");

    // 원본 연결 끊김 시 경고만 기록하고 OAuth/승인 상태는 유지한다
    manifest.markSourceDisconnected("원본 파일 삭제됨", FIXED_NOW);
    expect(manifest.sourceDisconnected).toBe(true);
    expect(manifest.approvalStatus).toBe("approved");
  });

  it("기기 권한은 선언한 앱에만 부여하고, 추가될 때만 재승인을 요구한다", () => {
    const base = {
      slug: "voice-memo",
      title: "음성 메모",
      description: "녹음 인앱",
      launchUrl: "https://voice.example.com/",
    };
    const parse = (extra: Record<string, unknown>) =>
      parseFellowAppJson(JSON.stringify({ ...base, ...extra }), "fellow-app.json");

    const undeclared = parse({});
    expect(undeclared.browserPermissions).toEqual([]);
    const declared = parse({ browserPermissions: ["microphone", "microphone", "camera", 1] });
    expect(declared.browserPermissions).toEqual(["microphone"]);

    const manifest = AppManifest.create({
      catalogItemId: "item-voice",
      launchUrl: undeclared.launchUrl,
      authMode: "none",
      now: FIXED_NOW,
    });
    expect(manifest.browserPermissions).toEqual([]);

    const reasons = detectAppSecurityEscalation(manifest, declared);
    expect(reasons).toEqual(["기기 권한이 추가되었습니다 (마이크)."]);

    // 재승인 전에는 마이크가 허용되지 않고, 승인한 뒤에만 반영된다
    const { slug: _slug, schemaVersion: _version, sourcePath: _path, ...pending } = declared;
    manifest.queueReapproval(
      { ...pending, reasons, detectedCommit: null, detectedAt: FIXED_NOW.toISOString() },
      FIXED_NOW,
    );
    expect(manifest.browserPermissions).toEqual([]);
    manifest.approvePendingUpdate(FIXED_NOW);
    expect(manifest.browserPermissions).toEqual(["microphone"]);

    // 다른 항목만 수정하면 유지되고, 권한을 줄이는 변경은(동일 launchUrl 기준) 재승인 없이 반영할 수 있다
    manifest.update({ launchUrl: "https://voice.example.com/v2" }, FIXED_NOW);
    expect(manifest.browserPermissions).toEqual(["microphone"]);
    expect(
      detectAppSecurityEscalation(manifest, parse({ launchUrl: "https://voice.example.com/v2" })),
    ).toEqual([]);
    manifest.update({ browserPermissions: [] }, FIXED_NOW);
    expect(manifest.browserPermissions).toEqual([]);
  });

  it("GitHub · GitLab · Gitea 웹훅 서명과 푸시 메타데이터를 정확히 검증한다", () => {
    const secret = "fellow_wh_test_secret_123456";
    const body = JSON.stringify({
      ref: "refs/heads/main",
      after: "deadbeef1234",
      repository: { full_name: "haekii-studio/fellow-app" },
    });
    const hmacHex = crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex");

    expect(
      verifyGitWebhookSignature({
        provider: "github",
        secret,
        rawBody: body,
        headers: { "X-Hub-Signature-256": `sha256=${hmacHex}` },
      }),
    ).toBe(true);
    expect(
      verifyGitWebhookSignature({
        provider: "github",
        secret,
        rawBody: body,
        headers: { "X-Hub-Signature-256": "sha256=wrong" },
      }),
    ).toBe(false);

    expect(
      verifyGitWebhookSignature({
        provider: "gitea",
        secret,
        rawBody: body,
        headers: { "X-Gitea-Signature": hmacHex },
      }),
    ).toBe(true);

    expect(
      verifyGitWebhookSignature({
        provider: "gitlab",
        secret,
        rawBody: body,
        headers: { "X-Gitlab-Token": secret },
      }),
    ).toBe(true);

    const ghPush = extractWebhookPushInfo("github", JSON.parse(body));
    expect(ghPush).toEqual({
      repoFullName: "haekii-studio/fellow-app",
      ref: "refs/heads/main",
      commitSha: "deadbeef1234",
    });

    const glPush = extractWebhookPushInfo("gitlab", {
      ref: "refs/heads/main",
      checkout_sha: "cafe0123",
      project: { path_with_namespace: "platform/hr-app" },
    });
    expect(glPush).toEqual({
      repoFullName: "platform/hr-app",
      ref: "refs/heads/main",
      commitSha: "cafe0123",
    });
  });
});
