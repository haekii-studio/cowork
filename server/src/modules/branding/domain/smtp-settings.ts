import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../shared/domain/entity-data";

export class WorkspaceSmtpSettings {
  static readonly SINGLETON_ID = 1;

  readonly id!: number;
  readonly enabled!: boolean;
  readonly requireEmailMfa!: boolean;
  readonly host!: string | null;
  readonly port!: number | null;
  readonly secure!: boolean;
  readonly username!: string | null;
  readonly passwordEncrypted!: string | null;
  readonly passwordHint!: string;
  readonly fromAddress!: string | null;
  readonly updatedByUserId!: string | null;
  readonly updatedAt!: Date;

  private constructor(data: EntityData<WorkspaceSmtpSettings>) {
    Object.assign(this, data);
  }

  static createDefault(now: Date): WorkspaceSmtpSettings {
    return new WorkspaceSmtpSettings({
      id: WorkspaceSmtpSettings.SINGLETON_ID,
      enabled: false,
      requireEmailMfa: false,
      host: null,
      port: 587,
      secure: false,
      username: null,
      passwordEncrypted: null,
      passwordHint: "",
      fromAddress: null,
      updatedByUserId: null,
      updatedAt: now,
    });
  }

  static reconstitute(data: EntityData<WorkspaceSmtpSettings>): WorkspaceSmtpSettings {
    return new WorkspaceSmtpSettings({
      ...data,
      passwordHint: data.passwordHint ?? "",
    });
  }

  update(
    patch: {
      enabled: boolean;
      requireEmailMfa?: boolean;
      host: string | null;
      port: number | null;
      secure: boolean;
      username: string | null;
      passwordEncrypted?: string | null;
      passwordHint?: string;
      fromAddress: string | null;
    },
    actorUserId: string,
    now: Date,
  ): void {
    const host = patch.host ? patch.host.trim() : null;
    const username = patch.username ? patch.username.trim() : null;
    const fromAddress = patch.fromAddress ? patch.fromAddress.trim() : null;
    const port = patch.port ?? null;

    if (port !== null && (!Number.isInteger(port) || port < 1 || port > 65535)) {
      throw new DomainRuleViolation("SMTP 포트 번호는 1~65535 범위의 정수여야 합니다.", [
        { field: "port", message: "올바른 포트 번호를 입력하세요." },
      ]);
    }

    if (patch.enabled) {
      if (!host) {
        throw new DomainRuleViolation("SMTP를 활성화하려면 호스트 주소를 입력해야 합니다.", [
          { field: "host", message: "SMTP 호스트를 입력하세요." },
        ]);
      }
      if (!port) {
        throw new DomainRuleViolation("SMTP를 활성화하려면 포트 번호를 입력해야 합니다.", [
          { field: "port", message: "SMTP 포트를 입력하세요." },
        ]);
      }
      if (!fromAddress || !fromAddress.includes("@")) {
        throw new DomainRuleViolation("SMTP를 활성화하려면 올바른 발신 이메일 주소를 입력해야 합니다.", [
          { field: "fromAddress", message: "발신 이메일 주소를 입력하세요." },
        ]);
      }
    }

    this.assign({
      enabled: patch.enabled,
      requireEmailMfa: patch.enabled ? Boolean(patch.requireEmailMfa ?? this.requireEmailMfa) : false,
      host,
      port,
      secure: patch.secure,
      username,
      passwordEncrypted:
        patch.passwordEncrypted !== undefined ? patch.passwordEncrypted : this.passwordEncrypted,
      passwordHint:
        patch.passwordEncrypted === null
          ? ""
          : patch.passwordHint !== undefined
            ? patch.passwordHint
            : this.passwordHint,
      fromAddress,
      updatedByUserId: actorUserId,
      updatedAt: now,
    });
  }

  /** 기존 암호문만 있고 힌트가 비어 있는 레거시 설정을 1회 보정합니다. */
  backfillPasswordHint(hint: string): void {
    if (!this.passwordEncrypted || this.passwordHint !== "") return;
    this.assign({ passwordHint: hint });
  }

  private assign(patch: Partial<EntityData<WorkspaceSmtpSettings>>): void {
    Object.assign(this, patch);
  }
}
