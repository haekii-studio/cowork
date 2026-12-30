import { describe, expect, it } from "vitest";
import { DomainRuleViolation } from "../src/shared/domain/domain-rule-violation";
import { AuditLog } from "../src/modules/audit/domain/audit-log";
import { WorkspaceSmtpSettings } from "../src/modules/branding/domain/smtp-settings";
import { AppInstallation } from "../src/modules/catalog/domain/app/app-installation";
import { AppManifest } from "../src/modules/catalog/domain/app/app-manifest";
import { Role } from "../src/modules/identity/domain/role/role";
import { Team } from "../src/modules/identity/domain/team/team";
import { TeamHierarchyPolicy } from "../src/modules/identity/domain/team/team-hierarchy.policy";
import { AiQuotaPolicy } from "../src/modules/identity/domain/user/ai-quota.policy";
import { UserInvitation } from "../src/modules/identity/domain/invitation/user-invitation";
import { OAuthClient } from "../src/modules/identity/domain/oauth/oauth-client";
import { OAuthGrant } from "../src/modules/identity/domain/oauth/oauth-grant";
import { OAuthToken } from "../src/modules/identity/domain/oauth/oauth-token";
import {
  computeS256Challenge,
  generateNumericOtp,
  verifyPkceS256,
} from "../src/modules/identity/domain/oauth/pkce.policy";
import { AuthOtp } from "../src/modules/identity/domain/otp/auth-otp";
import { HmacSessionSigner } from "../src/modules/identity/infrastructure/hmac-session-signer";
import { Notification } from "../src/modules/notifications/domain/notification/notification";
import { AppFile } from "../src/modules/storage/domain/app-file";

const NOW = new Date("2026-06-01T09:00:00.000Z");

describe("파운데이션 · 인앱 플랫폼 도메인 규칙", () => {
  describe("PKCE S256 및 OTP 정책", () => {
    it("유효한 code_verifier(43~128자)와 S256 챌린지가 일치할 때만 검증에 성공한다", () => {
      const verifier = "a".repeat(64);
      const challenge = computeS256Challenge(verifier);

      expect(verifyPkceS256(verifier, challenge)).toBe(true);
      expect(verifyPkceS256("b".repeat(64), challenge)).toBe(false);
      expect(verifyPkceS256("too-short", challenge)).toBe(false);
    });

    it("숫자 OTP는 지정 자릿수(기본 6자리)의 숫자 문자열을 생성한다", () => {
      const code = generateNumericOtp();
      expect(code).toMatch(/^\d{6}$/);
    });

    it("AuthOtp는 5회 실패·만료·1회 사용 이후 재사용을 차단한다", () => {
      const otp = AuthOtp.create({
        id: "otp-1",
        email: "User@Example.COM",
        codeHash: "hash",
        purpose: "login",
        now: NOW,
      });

      expect(otp.email).toBe("user@example.com");
      expect(otp.isUsable(NOW)).toBe(true);

      const afterExpiry = new Date(NOW.getTime() + AuthOtp.TTL_MS + 1);
      expect(otp.isUsable(afterExpiry)).toBe(false);

      for (let i = 0; i < AuthOtp.MAX_ATTEMPTS; i++) {
        otp.recordFailure();
      }
      expect(otp.isUsable(NOW)).toBe(false);
      expect(() => otp.markUsed(NOW)).toThrow(DomainRuleViolation);
    });
  });

  describe("초대장(UserInvitation) · 역할(Role) · 팀 트리(Team) · AI 한도(AiQuotaPolicy)", () => {
    it("초대장은 만료 전 1회만 수락 가능하며 수락 후 취소할 수 없다", () => {
      const inv = UserInvitation.create({
        id: "inv-1",
        email: "newcomer@example.com",
        role: "member",
        roleIds: ["00000000-0000-4000-8000-000000000003"],
        invitedBy: "admin-1",
        tokenHash: "tok-hash",
        expiresAt: new Date(NOW.getTime() + 60_000),
        now: NOW,
      });

      expect(inv.isPending(NOW)).toBe(true);
      inv.accept(new Date(NOW.getTime() + 1_000));
      expect(inv.isPending(new Date(NOW.getTime() + 2_000))).toBe(false);
      expect(() => inv.accept(new Date(NOW.getTime() + 2_000))).toThrow(DomainRuleViolation);
      expect(() => inv.revoke(new Date(NOW.getTime() + 2_000))).toThrow(DomainRuleViolation);
    });

    it("역할은 소문자 슬러그를 강제하고 시스템 오너의 삭제·권한 축소를 차단한다", () => {
      const customRole = Role.create({
        id: "role-1",
        slug: "  HR-Ops ",
        name: "인사 운영",
        permissions: ["knowledge.propose", "agents.use"],
        now: NOW,
      });
      expect(customRole.slug).toBe("hr-ops");
      expect(customRole.hasPermission("knowledge.propose")).toBe(true);
      // 상위 권한 선택 시 하위 조회 권한 자동 포함(implies)
      expect(customRole.hasPermission("knowledge.read")).toBe(true);
      expect(customRole.hasPermission("settings.manage")).toBe(false);

      // 레거시 키 입력도 v2 15키로 무손실 변환된다
      const legacyRole = Role.create({
        id: "role-legacy",
        slug: "legacy-ops",
        name: "레거시 운영",
        permissions: ["ontology.write", "bots.org.manage"],
        now: NOW,
      });
      expect(legacyRole.hasPermission("knowledge.write")).toBe(true);
      expect(legacyRole.hasPermission("knowledge.propose")).toBe(true);
      expect(legacyRole.hasPermission("knowledge.read")).toBe(true);
      expect(legacyRole.hasPermission("agents.manage")).toBe(true);
      expect(legacyRole.hasPermission("agents.use")).toBe(true);

      const ownerRole = Role.create({
        id: "00000000-0000-4000-8000-000000000001",
        slug: "owner",
        name: "소유자",
        isSystem: true,
        permissions: [],
        now: NOW,
      });
      expect(ownerRole.permissions).toHaveLength(15);
      expect(() => ownerRole.update({ permissions: ["agents.use"] }, NOW)).toThrow(
        DomainRuleViolation,
      );
      expect(() => ownerRole.softDelete(NOW)).toThrow(DomainRuleViolation);

      expect(() =>
        Role.create({
          id: "role-2",
          slug: "invalid slug!",
          name: "잘못된 역할",
          now: NOW,
        }),
      ).toThrow(DomainRuleViolation);
    });

    it("팀 계층 트리는 자기 참조와 순환 구조를 차단한다", () => {
      const root = Team.create({ id: "t-1", slug: "hq", name: "본부", now: NOW });
      const child = Team.create({
        id: "t-2",
        slug: "eng",
        name: "개발팀",
        parentId: "t-1",
        now: NOW,
      });
      const grandChild = Team.create({
        id: "t-3",
        slug: "fe",
        name: "프론트엔드",
        parentId: "t-2",
        now: NOW,
      });

      expect(() =>
        TeamHierarchyPolicy.assertNoCycle([root, child, grandChild], "t-1", "t-3"),
      ).toThrow(DomainRuleViolation);
      expect(() =>
        TeamHierarchyPolicy.assertNoCycle([root, child, grandChild], "t-2", "t-2"),
      ).toThrow(DomainRuleViolation);
      expect(TeamHierarchyPolicy.flattenWithDepth([grandChild, root, child]).map((x) => x.depth)).toEqual([
        0, 1, 2,
      ]);
    });

    it("AI 토큰 한도는 org 키에만 하드 차단을 적용하고 personal(BYOK)은 차단하지 않는다", () => {
      const warn80 = AiQuotaPolicy.evaluate({
        usedOrgTokens: 85_000,
        monthlyTokenLimit: 100_000,
        enforceHardBlock: true,
        billingSource: "org",
        monthKey: "2026-12",
      });
      expect(warn80.status).toBe("warn_80");
      expect(warn80.shouldBlock).toBe(false);
      expect(warn80.crossedWarningThreshold).toBe(80);

      const blockedOrg = AiQuotaPolicy.evaluate({
        usedOrgTokens: 105_000,
        monthlyTokenLimit: 100_000,
        enforceHardBlock: true,
        billingSource: "org",
        lastWarn80Month: "2026-12",
        monthKey: "2026-12",
      });
      expect(blockedOrg.status).toBe("blocked");
      expect(blockedOrg.shouldBlock).toBe(true);
      expect(blockedOrg.crossedWarningThreshold).toBe(100);

      const personalBypass = AiQuotaPolicy.evaluate({
        usedOrgTokens: 120_000,
        monthlyTokenLimit: 100_000,
        enforceHardBlock: true,
        billingSource: "personal",
      });
      expect(personalBypass.shouldBlock).toBe(false);
    });
  });

  describe("OAuth 클라이언트 · 동의(Grant) · 토큰 생명주기", () => {
    it("OAuthClient는 허용 스코프를 정규화하고 요청 스코프 포함 여부를 검사한다", () => {
      const client = OAuthClient.create({
        id: "cli-1",
        clientId: "cowork_app_123",
        clientSecretHash: "sec-hash",
        appSlug: "leave-app",
        name: "근태 미니앱",
        redirectUris: ["https://leave.example.com/cb"],
        allowedOrigins: ["https://leave.example.com"],
        allowedScopes: ["identity:read", "notifications:write", "identity:read"],
        now: NOW,
      });

      expect(client.allowedScopes).toEqual(["identity:read", "notifications:write"]);
      expect(client.allowsAllScopes(["identity:read"])).toBe(true);
      expect(client.allowsAllScopes(["files:write"])).toBe(false);
    });

    it("OAuthGrant는 철회(revoke) 즉시 모든 스코프 커버를 중단한다", () => {
      const grant = OAuthGrant.create({
        id: "gr-1",
        userId: "u-1",
        clientId: "cowork_app_123",
        approvedScopes: ["identity:read"],
        now: NOW,
      });

      expect(grant.coversScopes(["identity:read"])).toBe(true);
      grant.mergeScopes(["notifications:write"], NOW);
      expect(grant.coversScopes(["identity:read", "notifications:write"])).toBe(true);

      grant.revoke(NOW);
      expect(grant.isActive()).toBe(false);
      expect(grant.coversScopes(["identity:read"])).toBe(false);
    });

    it("인가 코드(code) 타입 OAuthToken은 1회 사용 후 재사용을 거부한다", () => {
      const code = OAuthToken.create({
        id: "tok-1",
        grantId: "gr-1",
        tokenType: "code",
        tokenHash: "h1",
        scopes: ["identity:read"],
        pkceChallenge: "challenge",
        pkceMethod: "S256",
        expiresAt: new Date(NOW.getTime() + OAuthToken.CODE_TTL_MS),
        now: NOW,
      });

      expect(code.isValid(NOW)).toBe(true);
      code.markUsed(NOW);
      expect(code.isValid(NOW)).toBe(false);
      expect(() => code.markUsed(NOW)).toThrow(DomainRuleViolation);
    });
  });

  describe("인앱 매니페스트(AppManifest) 및 설치(AppInstallation)", () => {
    it("launchUrl과 adminUrl의 origin을 allowedOrigins에 자동 포함하고 위험 스킴을 차단한다", () => {
      const manifest = AppManifest.create({
        catalogItemId: "item-1",
        launchUrl: "https://leave.example.com/app",
        adminUrl: "https://admin.leave.example.com/settings",
        authMode: "oauth",
        allowedGroupIds: ["grp-hr"],
        now: NOW,
      });

      expect(manifest.allowedOrigins).toEqual([
        "https://leave.example.com",
        "https://admin.leave.example.com",
      ]);
      expect(manifest.requestedScopes).toEqual(["identity:read"]);
      expect(manifest.isAccessibleTo("owner", [])).toBe(true);
      expect(manifest.isAccessibleTo("member", ["grp-hr"])).toBe(true);
      expect(manifest.isAccessibleTo("member", ["grp-dev"])).toBe(false);

      expect(() =>
        AppManifest.create({
          catalogItemId: "item-2",
          launchUrl: "javascript:alert(1)",
          authMode: "none",
          now: NOW,
        }),
      ).toThrow(DomainRuleViolation);
    });

    it("AppInstallation은 org 범위에서 userId null, personal 범위에서 userId 필수를 강제한다", () => {
      const orgInstall = AppInstallation.create({
        id: "inst-1",
        catalogItemId: "item-1",
        scope: "org",
        userId: null,
        pinned: true,
        now: NOW,
      });
      expect(orgInstall.pinned).toBe(true);

      expect(() =>
        AppInstallation.create({
          id: "inst-2",
          catalogItemId: "item-1",
          scope: "org",
          userId: "u-1",
          now: NOW,
        }),
      ).toThrow(DomainRuleViolation);

      expect(() =>
        AppInstallation.create({
          id: "inst-3",
          catalogItemId: "item-1",
          scope: "personal",
          userId: null,
          now: NOW,
        }),
      ).toThrow(DomainRuleViolation);
    });
  });

  describe("알림 · 파일 · 감사 로그 · SMTP 설정", () => {
    it("Notification은 오픈 리다이렉트 방지를 위해 상대 경로 딥링크만 허용한다", () => {
      const ok = Notification.create({
        id: "n-1",
        userId: "u-1",
        appSlug: "leave-app",
        title: "연차 신청이 도착했습니다",
        deepLinkPath: "/requests/42",
        now: NOW,
      });
      expect(ok.deepLinkPath).toBe("/requests/42");
      ok.markRead(NOW);
      expect(ok.readAt).toEqual(NOW);

      expect(() =>
        Notification.create({
          id: "n-2",
          userId: "u-1",
          appSlug: "leave-app",
          title: "악성 링크",
          deepLinkPath: "https://evil.example.com/phish",
          now: NOW,
        }),
      ).toThrow(DomainRuleViolation);

      expect(() =>
        Notification.create({
          id: "n-3",
          userId: "u-1",
          appSlug: "leave-app",
          title: "프로토콜 상대 링크",
          deepLinkPath: "//evil.example.com",
          now: NOW,
        }),
      ).toThrow(DomainRuleViolation);
    });

    it("AppFile은 경로 문자를 치환하고 10MB 크기 한도를 강제한다", () => {
      const file = AppFile.create({
        id: "f-1",
        appSlug: "Leave-App",
        ownerUserId: "u-1",
        fileName: "../증빙/진단서.pdf",
        blobSha256: "abc123",
        mimeType: "application/pdf",
        sizeBytes: 1024,
        now: NOW,
      });
      expect(file.appSlug).toBe("leave-app");
      expect(file.fileName).not.toContain("/");

      expect(() =>
        AppFile.create({
          id: "f-2",
          appSlug: "leave-app",
          ownerUserId: "u-1",
          fileName: "huge.bin",
          blobSha256: "def456",
          mimeType: "application/octet-stream",
          sizeBytes: AppFile.MAX_SIZE_BYTES + 1,
          now: NOW,
        }),
      ).toThrow(DomainRuleViolation);
    });

    it("AuditLog는 빈 action을 거부하고 메타데이터를 불변 복사한다", () => {
      const meta: Record<string, unknown> = { step: 1 };
      const log = AuditLog.create({
        id: "a-1",
        actorUserId: "u-1",
        action: "app.registered",
        metadata: meta,
        now: NOW,
      });
      meta.step = 999;
      expect(log.metadataJson.step).toBe(1);

      expect(() =>
        AuditLog.create({
          id: "a-2",
          action: "   ",
          now: NOW,
        }),
      ).toThrow(DomainRuleViolation);
    });

    it("WorkspaceSmtpSettings는 활성화 시 호스트·포트·발신 이메일 필수를 강제한다", () => {
      const smtp = WorkspaceSmtpSettings.createDefault(NOW);
      expect(smtp.enabled).toBe(false);

      expect(() =>
        smtp.update(
          {
            enabled: true,
            host: null,
            port: 587,
            secure: false,
            username: null,
            fromAddress: "noreply@example.com",
          },
          "admin-1",
          NOW,
        ),
      ).toThrow(DomainRuleViolation);

      smtp.update(
        {
          enabled: true,
          requireEmailMfa: true,
          host: "smtp.example.com",
          port: 465,
          secure: true,
          username: "mailer",
          passwordEncrypted: "v1.encrypted",
          fromAddress: "noreply@example.com",
        },
        "admin-1",
        NOW,
      );
      expect(smtp.enabled).toBe(true);
      expect(smtp.requireEmailMfa).toBe(true);
      expect(smtp.host).toBe("smtp.example.com");

      // SMTP를 비활성화하면 requireEmailMfa도 자동으로 꺼져 잠금 사고를 방지한다.
      smtp.update(
        {
          enabled: false,
          requireEmailMfa: true,
          host: "smtp.example.com",
          port: 465,
          secure: true,
          username: "mailer",
          fromAddress: "noreply@example.com",
        },
        "admin-1",
        NOW,
      );
      expect(smtp.requireEmailMfa).toBe(false);
    });

    it("HmacSessionSigner는 2단계 인증·기기 한도 챌린지 토큰을 세션 토큰으로 오용할 수 없도록 격리한다", () => {
      const signer = new HmacSessionSigner();
      const sessionToken = signer.sign("user-1", "session-1", NOW);
      const mfaToken = signer.signMfaChallenge("user-1", "user@example.com", NOW);
      const limitToken = signer.signDeviceLimitChallenge(
        {
          userId: "user-1",
          deviceId: "dev-6",
          deviceName: "iPhone · Safari",
          deviceType: "mobile",
          os: "iOS",
          browser: "Safari",
          userAgent: "Mozilla/5.0 (iPhone)",
          ipAddress: "127.0.0.1",
        },
        NOW,
      );

      expect(signer.verify(sessionToken, NOW)?.uid).toBe("user-1");
      expect(signer.verify(sessionToken, NOW)?.sid).toBe("session-1");
      expect(signer.verify(mfaToken, NOW)).toBeNull();
      expect(signer.verify(limitToken, NOW)).toBeNull();
      expect(signer.verifyMfaChallenge(mfaToken, NOW)?.email).toBe("user@example.com");
      expect(signer.verifyMfaChallenge(sessionToken, NOW)).toBeNull();
      expect(signer.verifyDeviceLimitChallenge(limitToken, NOW)?.deviceId).toBe("dev-6");
      expect(signer.verifyDeviceLimitChallenge(sessionToken, NOW)).toBeNull();
    });
  });
});
