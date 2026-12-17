import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Breadcrumb, Button } from "@haekii-studio/ui-react";
import { Icon } from "@haekii-studio/ui-react/icons";
import type { DenNavPath } from "./nav";
import { usePageChrome } from "./page-chrome";

export interface PageCrumb {
  label: string;
  to?: DenNavPath;
}

export interface PageProps {
  crumbs: readonly PageCrumb[];
  description?: ReactNode;
  actions?: ReactNode;
  create?: ReactNode;
  views?: ReactNode;
  tools?: ReactNode;
  below?: ReactNode;
  maxWidth?: number | "full";
  children: ReactNode;
}

/**
 * Den 표준 페이지 크롬.
 * - 데스크톱: 52px 단일 헤더(사이드바 접기 + Breadcrumb + 주요 동작) + 조건부 44px 툴바 줄 + 독립 스크롤 본문.
 * - 모바일: 뒤로/제목 상단 바 + 하단 PhoneBar 여백을 확보한 독립 스크롤 본문.
 */
export function Page({
  crumbs,
  description,
  actions,
  create,
  views,
  tools,
  below,
  maxWidth = 1240,
  children,
}: PageProps) {
  const { sidebarToggle } = usePageChrome();
  const currentTitle = crumbs[crumbs.length - 1]?.label ?? "Den";
  const parentCrumb = crumbs.length > 1 ? crumbs[crumbs.length - 2] : undefined;
  const hasToolbar = Boolean(views || tools);

  return (
    <div className="den-page-frame">
      <header className="den-page-bar">
        <div className="den-page-bar-left">
          <span className="den-desktop-only">{sidebarToggle}</span>

          <div className="den-desktop-only den-page-crumbs">
            <Breadcrumb size="s">
              {crumbs.map((crumb, index) => {
                const isLast = index === crumbs.length - 1;
                if (isLast || !crumb.to) {
                  return (
                    <span
                      key={`${crumb.label}-${index}`}
                      aria-current={isLast ? "page" : undefined}
                      className={isLast ? "den-crumb-current" : undefined}
                    >
                      {crumb.label}
                    </span>
                  );
                }
                return (
                  <Link key={`${crumb.label}-${index}`} to={crumb.to}>
                    {crumb.label}
                  </Link>
                );
              })}
            </Breadcrumb>
          </div>

          <div className="den-mobile-only den-mobile-title-row">
            {parentCrumb?.to ? (
              <Link to={parentCrumb.to} aria-label={`${parentCrumb.label}로 돌아가기`}>
                <Button variant="plain" size="s">
                  <Icon name="chevron-left" size={18} />
                </Button>
              </Link>
            ) : null}
            <h1 className="den-mobile-title">{currentTitle}</h1>
          </div>
        </div>

        {actions || create ? (
          <div className="den-page-bar-right">
            {actions}
            {create}
          </div>
        ) : null}
      </header>

      {hasToolbar ? (
        <div className="den-page-toolbar">
          <div className="den-page-toolbar-views">{views}</div>
          <div className="den-page-toolbar-tools">{tools}</div>
        </div>
      ) : null}

      {below ? <div className="den-page-below">{below}</div> : null}

      <div className="den-page-scroll">
        <div
          className="den-page-inner"
          style={maxWidth === "full" ? { maxWidth: "none" } : { maxWidth: `${maxWidth}px` }}
        >
          {description ? <p className="den-page-caption">{description}</p> : null}
          {children}
        </div>
      </div>
    </div>
  );
}
