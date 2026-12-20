export interface WorkspaceSmtpView {
  enabled: boolean;
  requireEmailMfa: boolean;
  host: string | null;
  port: number | null;
  secure: boolean;
  username: string | null;
  hasPassword: boolean;
  passwordHint: string | null;
  fromAddress: string | null;
  updatedAt: string;
}

export interface TestMailResultView {
  delivered: boolean;
  reason?: string;
}
