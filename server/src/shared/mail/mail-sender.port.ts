export type MailTemplatePayload =
  | {
      kind: "invitation";
      inviterName: string;
      recipientEmail: string;
      inviteUrl: string;
      roleName?: string | null;
      teamName?: string | null;
      expiresAt: Date;
    }
  | {
      kind: "login_otp";
      code: string;
      expiresInMinutes: number;
    }
  | {
      kind: "smtp_test";
      recipientEmail: string;
      sentAt: Date;
    };

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  fromName?: string;
  template?: MailTemplatePayload;
}

export interface MailDeliveryResult {
  delivered: boolean;
  reason?: string;
}

export interface MailSenderPort {
  send(message: MailMessage): Promise<MailDeliveryResult>;
  isEmailMfaRequired(): Promise<boolean>;
}

export const MAIL_SENDER_TOKEN = Symbol("MAIL_SENDER");
