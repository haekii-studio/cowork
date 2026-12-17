import type { ReactNode } from "react";
import { Card } from "@haekii-studio/ui-react";
import { Page, type PageCrumb } from "./page";

export interface SettingsPageProps {
  crumbs: readonly PageCrumb[];
  description?: ReactNode;
  actions?: ReactNode;
  create?: ReactNode;
  views?: ReactNode;
  tools?: ReactNode;
  children: ReactNode;
}

/**
 * 720px 단일 열 설정 페이지 표준 레이아웃.
 */
export function SettingsPage({
  crumbs,
  description,
  actions,
  create,
  views,
  tools,
  children,
}: SettingsPageProps) {
  return (
    <Page
      crumbs={crumbs}
      description={description}
      actions={actions}
      create={create}
      views={views}
      tools={tools}
      maxWidth={720}
    >
      <div className="den-settings-stack">{children}</div>
    </Page>
  );
}

export interface SettingsSectionProps {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}

export function SettingsSection({
  title,
  description,
  actions,
  children,
}: SettingsSectionProps) {
  return (
    <section className="den-settings-section">
      <div className="den-settings-section-head">
        <div>
          <h2 className="den-settings-section-title">{title}</h2>
          {description ? <p className="den-settings-section-desc">{description}</p> : null}
        </div>
        {actions ? <div>{actions}</div> : null}
      </div>
      <Card variant="outlined" size="s" className="den-settings-card">
        <div className="den-settings-list">{children}</div>
      </Card>
    </section>
  );
}

export interface SettingsRowProps {
  label: ReactNode;
  description?: ReactNode;
  control: ReactNode;
}

export function SettingsRow({ label, description, control }: SettingsRowProps) {
  return (
    <div className="den-settings-row">
      <div className="den-settings-row-meta">
        <div className="den-settings-row-label">{label}</div>
        {description ? <div className="den-settings-row-desc">{description}</div> : null}
      </div>
      <div className="den-settings-row-control">{control}</div>
    </div>
  );
}
