import type { ReactNode } from "react";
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
 * 720px 단일 열 설정 페이지 표준 레이아웃 (C2 무테두리 틴트 면 그룹 적용).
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
      <div className="cowork-settings-stack">{children}</div>
    </Page>
  );
}

export interface SettingsSectionProps {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** 행 리스트 대신 자유 양식(패딩 포함)을 담을 때 true */
  padded?: boolean;
  children: ReactNode;
}

/**
 * 좁은 단일 열 설정 페이지용 무테두리 틴트 면 그룹(C2 — iOS 설정 스타일).
 * 데스크톱과 모바일 모두 외곽선 중첩 없이 부드러운 면 색 차이만으로 영역을 구분합니다.
 */
export function SettingsSection({
  title,
  description,
  actions,
  padded = false,
  children,
}: SettingsSectionProps) {
  return (
    <section className="cowork-settings-section">
      <div className="cowork-settings-section-head">
        <div>
          <h2 className="cowork-settings-section-title">{title}</h2>
          {description ? <p className="cowork-settings-section-desc">{description}</p> : null}
        </div>
        {actions ? <div className="cowork-settings-section-actions">{actions}</div> : null}
      </div>
      <div className="cowork-settings-group" data-padded={padded ? "" : undefined}>
        {padded ? children : <div className="cowork-settings-list">{children}</div>}
      </div>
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
    <div className="cowork-settings-row">
      <div className="cowork-settings-row-meta">
        <div className="cowork-settings-row-label">{label}</div>
        {description ? <div className="cowork-settings-row-desc">{description}</div> : null}
      </div>
      <div className="cowork-settings-row-control">{control}</div>
    </div>
  );
}

export interface FlatSectionProps {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}

/**
 * 넓은 콘텐츠·워크벤치 페이지용 플랫 섹션(C1 — Linear · Apple macOS 스타일).
 * 테두리 카드 없이 여백과 1px 얇은 가로 구분선만으로 시원하게 구획합니다.
 */
export function FlatSection({ title, description, actions, children }: FlatSectionProps) {
  return (
    <section className="cowork-flat-section">
      <div className="cowork-flat-section-head">
        <div className="cowork-flat-section-meta">
          <h2 className="cowork-flat-section-title">{title}</h2>
          {description ? <p className="cowork-flat-section-desc">{description}</p> : null}
        </div>
        {actions ? <div className="cowork-flat-section-actions">{actions}</div> : null}
      </div>
      <div className="cowork-flat-section-body">{children}</div>
    </section>
  );
}
