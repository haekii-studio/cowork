import { Inject, Injectable } from "@nestjs/common";
import { getEnv } from "../../../../shared/config/env";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { MAIL_SENDER_TOKEN, type MailSenderPort } from "../../../../shared/mail/mail-sender.port";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import {
  decryptSecret,
  encryptSecret,
  maskSecretHint,
} from "../../../../shared/security/secret-box";
import type { AuthPrincipal } from "../../../identity";
import { WorkspaceSmtpSettings } from "../../domain/smtp-settings";
import {
  SMTP_SETTINGS_REPOSITORY_TOKEN,
  type SmtpSettingsRepository,
} from "../../domain/smtp-settings.repository";
import type { SendTestMailRequest, UpdateSmtpSettingsRequest } from "./smtp.requests";
import type { TestMailResultView, WorkspaceSmtpView } from "./smtp.views";

@Injectable()
export class SmtpSettingsService {
  constructor(
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(SMTP_SETTINGS_REPOSITORY_TOKEN)
    private readonly repo: SmtpSettingsRepository,
    @Inject(MAIL_SENDER_TOKEN)
    private readonly mailSender: MailSenderPort,
  ) {}

  async getSettings(): Promise<WorkspaceSmtpView> {
    const now = this.clock.now();
    const existing = await this.tx.inReadTx(() => this.repo.findSingleton());
    const settings = existing ?? WorkspaceSmtpSettings.createDefault(now);
    const resolved = await this.backfillPasswordHintOnce(settings);
    return SmtpSettingsService.toView(resolved);
  }

  async updateSettings(
    principal: AuthPrincipal,
    body: UpdateSmtpSettingsRequest,
  ): Promise<WorkspaceSmtpView> {
    const now = this.clock.now();
    const masterSecret = SmtpSettingsService.masterSecret();

    let nextPasswordEncrypted: string | null | undefined = undefined;
    let nextPasswordHint: string | undefined = undefined;
    if (body.password === null) {
      nextPasswordEncrypted = null;
      nextPasswordHint = "";
    } else if (typeof body.password === "string" && body.password.length > 0) {
      nextPasswordEncrypted = encryptSecret(body.password, masterSecret);
      nextPasswordHint = maskSecretHint(body.password);
    }

    const updated = await this.tx.inWriteTx(async () => {
      const existing =
        (await this.repo.findSingleton()) ?? WorkspaceSmtpSettings.createDefault(now);
      existing.update(
        {
          enabled: body.enabled,
          requireEmailMfa: body.requireEmailMfa,
          host: body.host !== undefined ? body.host : existing.host,
          port: body.port !== undefined ? body.port : existing.port,
          secure: body.secure,
          username: body.username !== undefined ? body.username : existing.username,
          passwordEncrypted: nextPasswordEncrypted,
          passwordHint: nextPasswordHint,
          fromAddress: body.fromAddress !== undefined ? body.fromAddress : existing.fromAddress,
        },
        principal.userId,
        now,
      );
      await this.repo.save(existing);
      return existing;
    });

    const resolved = await this.backfillPasswordHintOnce(updated);
    return SmtpSettingsService.toView(resolved);
  }

  async sendTestMail(body: SendTestMailRequest): Promise<TestMailResultView> {
    return this.mailSender.send({
      to: body.to,
      subject: "[Fellow] SMTP 테스트 메일",
      text: "Fellow 워크스페이스 SMTP 설정이 정상적으로 연결되었습니다.",
      template: {
        kind: "smtp_test",
        recipientEmail: body.to,
        sentAt: this.clock.now(),
      },
    });
  }

  private static masterSecret(): string {
    const env = getEnv();
    return env.FELLOW_SECRET_KEY ?? env.SESSION_SECRET;
  }

  /**
   * 힌트 컬럼 추가 전 저장된 레거시 암호문만 최초 1회 복호화해 DB에 기록합니다.
   * 동시 수정 덮어쓰기를 피하려고 쓰기 트랜잭션 안에서 최신 행을 다시 확인합니다.
   */
  private async backfillPasswordHintOnce(
    settings: WorkspaceSmtpSettings,
  ): Promise<WorkspaceSmtpSettings> {
    if (!settings.passwordEncrypted || settings.passwordHint !== "") {
      return settings;
    }

    let computedHint: string;
    try {
      const plain = decryptSecret(settings.passwordEncrypted, SmtpSettingsService.masterSecret());
      computedHint = maskSecretHint(plain);
    } catch {
      computedHint = "••••••••";
    }

    return this.tx.inWriteTx(async () => {
      const fresh = await this.repo.findSingleton();
      if (!fresh) return settings;
      if (!fresh.passwordEncrypted || fresh.passwordHint !== "") {
        return fresh;
      }
      fresh.backfillPasswordHint(computedHint);
      await this.repo.save(fresh);
      return fresh;
    });
  }

  private static toView(settings: WorkspaceSmtpSettings): WorkspaceSmtpView {
    const passwordHint = settings.passwordEncrypted
      ? settings.passwordHint || "••••••••"
      : null;

    return {
      enabled: settings.enabled,
      requireEmailMfa: settings.requireEmailMfa,
      host: settings.host,
      port: settings.port,
      secure: settings.secure,
      username: settings.username,
      hasPassword: settings.passwordEncrypted !== null,
      passwordHint,
      fromAddress: settings.fromAddress,
      updatedAt: settings.updatedAt.toISOString(),
    };
  }
}
