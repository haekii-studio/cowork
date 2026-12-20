import type { WorkspaceSmtpSettings } from "./smtp-settings";

export interface SmtpSettingsRepository {
  findSingleton(): Promise<WorkspaceSmtpSettings | null>;
  save(settings: WorkspaceSmtpSettings): Promise<void>;
}

export const SMTP_SETTINGS_REPOSITORY_TOKEN = Symbol("SMTP_SETTINGS_REPOSITORY");
