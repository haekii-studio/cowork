import { DomainRuleViolation } from "../../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../../shared/domain/entity-data";

export class GitConnection {
  private static readonly DEFAULT_BASE_URLS: Readonly<Record<GitProvider, string>> = {
    github: "https://api.github.com",
    gitlab: "https://gitlab.com",
    gitea: "",
  };

  readonly id!: string;
  readonly name!: string;
  readonly provider!: GitProvider;
  readonly authMethod!: GitAuthMethod;
  readonly baseUrl!: string;
  readonly allowPrivateNetwork!: boolean;
  readonly tokenEncrypted!: string;
  readonly tokenHint!: string;
  readonly appId!: string | null;
  readonly installationId!: string | null;
  readonly webhookSecretEncrypted!: string;
  readonly webhookSecretHint!: string;
  readonly enabled!: boolean;
  readonly pollIntervalSeconds!: number;
  readonly verifiedAccount!: string | null;
  readonly verifiedAt!: Date | null;
  readonly lastError!: string | null;
  readonly createdBy!: string | null;
  readonly createdAt!: Date;
  readonly updatedAt!: Date;
  readonly deletedAt!: Date | null;

  private constructor(data: EntityData<GitConnection>) {
    Object.assign(this, data);
  }

  static normalizeBaseUrl(provider: GitProvider, rawBaseUrl?: string | null): string {
    const trimmed = (rawBaseUrl ?? "").trim();
    const candidate = trimmed || GitConnection.DEFAULT_BASE_URLS[provider];
    if (!candidate) {
      throw new DomainRuleViolation("셀프호스트 Gitea 연결에는 서버 Base URL이 필수입니다.", [
        { field: "baseUrl", message: "예: https://git.company.com" },
      ]);
    }
    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      throw new DomainRuleViolation("서버 Base URL 형식이 올바르지 않습니다.", [
        { field: "baseUrl", message: "http:// 또는 https://로 시작하는 URL을 입력하세요." },
      ]);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new DomainRuleViolation("Git 서버 Base URL은 http 또는 https만 허용됩니다.");
    }
    if (parsed.username || parsed.password) {
      throw new DomainRuleViolation("URL에 사용자명·비밀번호를 직접 포함할 수 없습니다.");
    }
    // 끝 슬래시와 /api/v4, /api/v1 접미사를 제거해 일관된 호스트 기준 URL로 정규화한다.
    let normalized = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
    if (provider === "gitlab") {
      normalized = normalized.replace(/\/api\/v4$/i, "");
    } else if (provider === "gitea") {
      normalized = normalized.replace(/\/api\/v1$/i, "");
    }
    return normalized;
  }

  static create(params: {
    id: string;
    name: string;
    provider: GitProvider;
    authMethod: GitAuthMethod;
    baseUrl?: string | null;
    allowPrivateNetwork?: boolean;
    tokenEncrypted: string;
    tokenHint: string;
    appId?: string | null;
    installationId?: string | null;
    webhookSecretEncrypted: string;
    webhookSecretHint: string;
    enabled?: boolean;
    pollIntervalSeconds?: number;
    verifiedAccount?: string | null;
    verifiedAt?: Date | null;
    createdBy: string | null;
    now: Date;
  }): GitConnection {
    const name = params.name.trim();
    if (!name || name.length > 80) {
      throw new DomainRuleViolation("Git 호스팅 연결 이름은 1~80자여야 합니다.");
    }
    if (params.authMethod === "github_app" && params.provider !== "github") {
      throw new DomainRuleViolation("GitHub App 인증 방식은 GitHub 연결에서만 사용할 수 있습니다.");
    }
    const baseUrl = GitConnection.normalizeBaseUrl(params.provider, params.baseUrl);
    const pollInterval = Math.min(Math.max(60, params.pollIntervalSeconds ?? 300), 86400);

    return new GitConnection({
      id: params.id,
      name,
      provider: params.provider,
      authMethod: params.authMethod,
      baseUrl,
      allowPrivateNetwork: Boolean(params.allowPrivateNetwork),
      tokenEncrypted: params.tokenEncrypted,
      tokenHint: params.tokenHint,
      appId: params.appId?.trim() || null,
      installationId: params.installationId?.trim() || null,
      webhookSecretEncrypted: params.webhookSecretEncrypted,
      webhookSecretHint: params.webhookSecretHint,
      enabled: params.enabled ?? true,
      pollIntervalSeconds: pollInterval,
      verifiedAccount: params.verifiedAccount?.trim() || null,
      verifiedAt: params.verifiedAt ?? null,
      lastError: null,
      createdBy: params.createdBy,
      createdAt: params.now,
      updatedAt: params.now,
      deletedAt: null,
    });
  }

  static reconstitute(data: EntityData<GitConnection>): GitConnection {
    return new GitConnection(data);
  }

  /**
   * 연결 설정을 수정합니다.
   * 보안 가드: baseUrl이 바뀔 때 기존 암호화 토큰을 새 호스트로 자동 전송하면 SSRF로 자격증명이 유출되므로 반드시 새 토큰 제출을 강제합니다.
   */
  updateConfig(
    patch: {
      name?: string;
      authMethod?: GitAuthMethod;
      baseUrl?: string;
      allowPrivateNetwork?: boolean;
      tokenEncrypted?: string;
      tokenHint?: string;
      appId?: string | null;
      installationId?: string | null;
      enabled?: boolean;
      pollIntervalSeconds?: number;
    },
    now: Date,
  ): void {
    const nextBaseUrl =
      patch.baseUrl !== undefined
        ? GitConnection.normalizeBaseUrl(this.provider, patch.baseUrl)
        : this.baseUrl;

    if (nextBaseUrl !== this.baseUrl && !patch.tokenEncrypted) {
      throw new DomainRuleViolation(
        "서버 Base URL을 변경할 때는 보안을 위해 새 인증 토큰을 함께 입력해야 합니다.",
      );
    }

    const nextAuthMethod = patch.authMethod ?? this.authMethod;
    if (nextAuthMethod === "github_app" && this.provider !== "github") {
      throw new DomainRuleViolation("GitHub App 인증 방식은 GitHub 연결에서만 사용할 수 있습니다.");
    }

    const nextName = patch.name !== undefined ? patch.name.trim() : this.name;
    if (!nextName || nextName.length > 80) {
      throw new DomainRuleViolation("Git 호스팅 연결 이름은 1~80자여야 합니다.");
    }

    this.assign({
      name: nextName,
      authMethod: nextAuthMethod,
      baseUrl: nextBaseUrl,
      allowPrivateNetwork:
        patch.allowPrivateNetwork !== undefined
          ? patch.allowPrivateNetwork
          : this.allowPrivateNetwork,
      tokenEncrypted: patch.tokenEncrypted ?? this.tokenEncrypted,
      tokenHint: patch.tokenHint ?? this.tokenHint,
      appId: patch.appId !== undefined ? patch.appId?.trim() || null : this.appId,
      installationId:
        patch.installationId !== undefined
          ? patch.installationId?.trim() || null
          : this.installationId,
      enabled: patch.enabled !== undefined ? patch.enabled : this.enabled,
      pollIntervalSeconds:
        patch.pollIntervalSeconds !== undefined
          ? Math.min(Math.max(60, patch.pollIntervalSeconds), 86400)
          : this.pollIntervalSeconds,
      updatedAt: now,
    });
  }

  markVerified(account: string | null, now: Date): void {
    this.assign({
      verifiedAccount: account?.trim() || this.verifiedAccount,
      verifiedAt: now,
      lastError: null,
      updatedAt: now,
    });
  }

  markError(message: string, now: Date): void {
    this.assign({
      lastError: message.trim().slice(0, 1000),
      updatedAt: now,
    });
  }

  rotateWebhookSecret(secretEncrypted: string, secretHint: string, now: Date): void {
    this.assign({
      webhookSecretEncrypted: secretEncrypted,
      webhookSecretHint: secretHint,
      updatedAt: now,
    });
  }

  softDelete(now: Date): void {
    this.assign({
      enabled: false,
      deletedAt: now,
      updatedAt: now,
    });
  }

  private assign(patch: Partial<EntityData<GitConnection>>): void {
    Object.assign(this, patch);
  }
}

export type GitProvider = "github" | "gitlab" | "gitea";
export type GitAuthMethod = "pat" | "github_app";
