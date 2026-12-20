export interface MailMessage {
  to: string;
  subject: string;
  text: string;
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
