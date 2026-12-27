import net from "node:net";
import tls from "node:tls";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { getEnv } from "../config/env";
import { TX_MANAGER_TOKEN } from "../persistence/database.tokens";
import { workspaceSmtpSettings } from "../persistence/schema";
import type { TxManager } from "../persistence/tx-manager";
import { decryptSecret } from "../security/secret-box";
import type { MailDeliveryResult, MailMessage, MailSenderPort } from "./mail-sender.port";

interface LoadedSmtpConfig {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  username: string | null;
  password: string | null;
  fromAddress: string;
}

/**
 * 워크스페이스 SMTP 설정(`workspace_smtp_settings`)을 읽어 메일을 발송합니다.
 * SMTP가 비활성 상태면 오류 없이 미발송 결과를 반환해 초대 링크 복사 / 개발 로그 폴백을 허용합니다.
 */
@Injectable()
export class SmtpMailSender implements MailSenderPort {
  private readonly logger = new Logger(SmtpMailSender.name);

  constructor(@Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager) {}

  async isEmailMfaRequired(): Promise<boolean> {
    const row = await this.tx.inReadTx(async () => {
      const rows = await this.tx
        .current()
        .select({
          enabled: workspaceSmtpSettings.enabled,
          requireEmailMfa: workspaceSmtpSettings.requireEmailMfa,
        })
        .from(workspaceSmtpSettings)
        .where(eq(workspaceSmtpSettings.id, 1))
        .limit(1);
      return rows[0] ?? null;
    });
    return Boolean(row?.enabled && row.requireEmailMfa);
  }

  async send(message: MailMessage): Promise<MailDeliveryResult> {
    const config = await this.loadConfig();
    if (!config || !config.enabled) {
      this.logger.log(`[SMTP 비활성] 수신자=${message.to} 제목="${message.subject}"`);
      return { delivered: false, reason: "smtp_disabled" };
    }

    try {
      // 외부 네트워크 I/O는 DB 트랜잭션 바깥에서 수행합니다.
      await this.deliverViaSmtp(config, message);
      return { delivered: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(`SMTP 발송 실패(${message.to}): ${msg}`);
      return { delivered: false, reason: msg };
    }
  }

  private async loadConfig(): Promise<LoadedSmtpConfig | null> {
    const row = await this.tx.inReadTx(async () => {
      const rows = await this.tx
        .current()
        .select()
        .from(workspaceSmtpSettings)
        .where(eq(workspaceSmtpSettings.id, 1))
        .limit(1);
      return rows[0] ?? null;
    });
    if (!row || !row.enabled || !row.host || !row.port || !row.fromAddress) {
      return null;
    }
    const env = getEnv();
    const masterSecret = env.COWORK_SECRET_KEY ?? env.SESSION_SECRET;
    let password: string | null = null;
    if (row.passwordEncrypted) {
      password = decryptSecret(row.passwordEncrypted, masterSecret);
    }
    return {
      enabled: row.enabled,
      host: row.host,
      port: row.port,
      secure: row.secure,
      username: row.username ?? null,
      password,
      fromAddress: row.fromAddress,
    };
  }

  private async deliverViaSmtp(config: LoadedSmtpConfig, message: MailMessage): Promise<void> {
    // SMTP 명령 인젝션(CRLF)을 차단하기 위해 봉투 주소를 사전에 검증합니다.
    if (/[\r\n]/.test(config.fromAddress) || /[\r\n]/.test(message.to)) {
      throw new Error("SMTP 주소에 허용되지 않는 개행 문자가 포함되어 있습니다.");
    }

    let socket: net.Socket | tls.TLSSocket = await new Promise((resolve, reject) => {
      const s = config.secure
        ? tls.connect({ host: config.host, port: config.port, servername: config.host })
        : net.connect({ host: config.host, port: config.port });
      s.setTimeout(10_000, () => {
        s.destroy(new Error("SMTP 연결 시간 초과"));
      });
      s.once("error", reject);
      s.once(config.secure ? "secureConnect" : "connect", () => resolve(s));
    });

    const readReply = (): Promise<string> =>
      new Promise((resolve, reject) => {
        let buffer = "";
        const onData = (chunk: Buffer) => {
          buffer += chunk.toString("utf8");
          const lines = buffer.split("\r\n").filter(Boolean);
          const last = lines[lines.length - 1];
          if (last && /^\d{3} /.test(last)) {
            cleanup();
            resolve(buffer);
          }
        };
        const onErr = (err: Error) => {
          cleanup();
          reject(err);
        };
        const onEnd = () => {
          cleanup();
          reject(new Error("SMTP 연결이 예기치 않게 종료되었습니다."));
        };
        const onClose = (hadError: boolean) => {
          cleanup();
          reject(
            new Error(
              hadError ? "SMTP 연결이 오류로 종료되었습니다." : "SMTP 연결이 닫혔습니다.",
            ),
          );
        };
        const cleanup = () => {
          socket.off("data", onData);
          socket.off("error", onErr);
          socket.off("end", onEnd);
          socket.off("close", onClose);
        };
        socket.on("data", onData);
        socket.once("error", onErr);
        socket.once("end", onEnd);
        socket.once("close", onClose);
      });

    const command = async (
      line: string,
      expectedPrefix: string,
      label?: string,
    ): Promise<string> => {
      socket.write(`${line}\r\n`);
      const reply = await readReply();
      if (!reply.startsWith(expectedPrefix)) {
        const safeLabel = label ?? line.split(" ")[0];
        throw new Error(`SMTP 오류(${safeLabel}): ${reply.trim()}`);
      }
      return reply;
    };

    try {
      const greeting = await readReply();
      if (!greeting.startsWith("220")) {
        throw new Error(`SMTP 인사 오류: ${greeting.trim()}`);
      }
      const ehlo = await command("EHLO cowork.local", "250");
      if (!config.secure && ehlo.toUpperCase().includes("STARTTLS")) {
        await command("STARTTLS", "220");
        socket = await new Promise<tls.TLSSocket>((resolve, reject) => {
          const upgraded = tls.connect({ socket, servername: config.host });
          upgraded.once("error", reject);
          upgraded.once("secureConnect", () => resolve(upgraded));
        });
        await command("EHLO cowork.local", "250");
      }
      if (config.username && config.password) {
        await command("AUTH LOGIN", "334");
        await command(Buffer.from(config.username, "utf8").toString("base64"), "334", "AUTH USER");
        await command(
          Buffer.from(config.password, "utf8").toString("base64"),
          "235",
          "AUTH PASSWORD",
        );
      }
      await command(`MAIL FROM:<${config.fromAddress}>`, "250");
      await command(`RCPT TO:<${message.to}>`, "250");
      await command("DATA", "354");
      const safeBody = message.text.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
      const encodedSubject = `=?UTF-8?B?${Buffer.from(message.subject, "utf8").toString("base64")}?=`;
      const payload = [
        `From: <${config.fromAddress}>`,
        `To: <${message.to}>`,
        `Subject: ${encodedSubject}`,
        "MIME-Version: 1.0",
        "Content-Type: text/plain; charset=UTF-8",
        "",
        safeBody,
        ".",
      ].join("\r\n");
      await command(payload, "250");
      await command("QUIT", "221").catch((_ignored) => {
        // 일부 SMTP 서버는 QUIT 직후 즉시 소켓을 닫으므로 종료 오류는 무시합니다.
      });
    } finally {
      socket.destroy();
    }
  }
}
