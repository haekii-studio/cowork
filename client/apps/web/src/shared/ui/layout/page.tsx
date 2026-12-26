import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Breadcrumb, Button } from "@haekii-studio/ui-react";
import { Icon } from "@/shared/ui/icon";
import type { DenNavPath } from "./nav";
import { usePageChrome } from "./page-chrome";
import {
  PageMobileSearchContext,
  type PageMobileSearchConfig,
} from "./page-mobile-search";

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
  /** 모바일 필터 토글 버튼에 활성 필터 표시 점을 띄울지 여부 */
  toolsActive?: boolean;
  below?: ReactNode;
  /** 상단 헤더·툴바 경계선과 불투명 배경을 걷어내고 배너 배경 위에 띄울지 여부 */
  borderlessChrome?: boolean;
  /** 페이지 상단 전체 너비에 깔리는 배경 장식 레이어 */
  backdrop?: ReactNode;
  maxWidth?: number | "full";
  children: ReactNode;
}

/**
 * Cowork 전역 표준 페이지 크롬.
 * - 데스크톱: 52px 단일 헤더(사이드바 토글 + Breadcrumb + 액션) + 44px 1줄 툴바(좌 뷰 탭 · 우 검색/필터 수평 정렬).
 * - 모바일: 52px 단일 헤더(뒤로/제목 + 핵심 액션) + 44px 1줄 툴바(가로 스크롤 뷰 탭 + 접이식 필터 토글 버튼).
 */
export function Page({
  crumbs,
  description,
  actions,
  create,
  views,
  tools,
  toolsActive = false,
  below,
  borderlessChrome = false,
  backdrop,
  maxWidth = 1240,
  children,
}: PageProps) {
  const { sidebarToggle } = usePageChrome();
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [mobileSearch, setMobileSearch] = useState<PageMobileSearchConfig | null>(null);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);

  const mobileSearchContextValue = useMemo(
    () => ({ setSearchConfig: setMobileSearch }),
    [],
  );

  const isMobileSearchExpanded = Boolean(
    mobileSearch && (mobileSearchOpen || mobileSearch.value.length > 0),
  );

  useEffect(() => {
    if (!mobileSearchOpen || !mobileSearch) return;
    const frameId = requestAnimationFrame(() => {
      mobileSearchInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frameId);
  }, [mobileSearchOpen, mobileSearch]);

  // 모바일에서는 Pull-to-Refresh를 위해 문서 스크롤(window.scrollY)을 쓰므로 함께 감지합니다.
  useEffect(() => {
    const onWindowScroll = () => {
      const next = window.scrollY > 4;
      setScrolled((prev) => (prev === next ? prev : next));
    };
    window.addEventListener("scroll", onWindowScroll, { passive: true });
    return () => window.removeEventListener("scroll", onWindowScroll);
  }, []);

  const currentTitle = crumbs[crumbs.length - 1]?.label ?? "Cowork";
  const parentCrumb = crumbs.length > 1 ? crumbs[crumbs.length - 2] : undefined;
  const hasToolbar = Boolean(views || tools);

  return (
    <PageMobileSearchContext.Provider value={mobileSearchContextValue}>
      <div
        className="cowork-page-frame"
        data-chrome={borderlessChrome ? "borderless" : undefined}
        data-scrolled={scrolled ? "" : undefined}
      >
        <header
          className="cowork-page-bar"
          data-mobile-search-open={isMobileSearchExpanded ? "" : undefined}
        >
          <div className="cowork-page-bar-left">
            <span className="cowork-desktop-only">{sidebarToggle}</span>

            <div className="cowork-desktop-only cowork-page-crumbs">
              <Breadcrumb size="s">
                {crumbs.map((crumb, index) => {
                  const isLast = index === crumbs.length - 1;
                  if (isLast) {
                    return (
                      <h1
                        key={`${crumb.label}-${index}`}
                        aria-current="page"
                        className="cowork-crumb-current"
                      >
                        {crumb.label}
                      </h1>
                    );
                  }
                  if (!crumb.to) {
                    return <span key={`${crumb.label}-${index}`}>{crumb.label}</span>;
                  }
                  return (
                    <Link key={`${crumb.label}-${index}`} to={crumb.to}>
                      {crumb.label}
                    </Link>
                  );
                })}
              </Breadcrumb>
            </div>

            <div className="cowork-mobile-only cowork-mobile-title-row">
              {parentCrumb?.to ? (
                <Button
                  render={<Link to={parentCrumb.to} />}
                  variant="plain"
                  size="s"
                  className="cowork-header-icon-btn"
                  aria-label={`${parentCrumb.label}로 돌아가기`}
                >
                  <Icon name="chevron-left" size={18} />
                </Button>
              ) : null}
              <h1 className="cowork-mobile-title">{currentTitle}</h1>
            </div>
          </div>

          <div className="cowork-page-bar-right">
            {mobileSearch || actions ? (
              <div
                className="cowork-page-bar-glass-group"
                data-mobile-only={!actions && mobileSearch ? "" : undefined}
              >
                {mobileSearch ? (
                  <Button
                    type="button"
                    variant="plain"
                    size="s"
                    className="cowork-header-icon-btn cowork-mobile-only cowork-header-search-trigger"
                    aria-label={mobileSearch.label}
                    onClick={() => setMobileSearchOpen(true)}
                  >
                    <Icon name="search" size={18} />
                  </Button>
                ) : null}
                {actions}
              </div>
            ) : null}
            {create}
          </div>

          {isMobileSearchExpanded && mobileSearch ? (
            <div className="cowork-page-bar-search cowork-mobile-only" role="search">
              <div className="cowork-page-mobile-search-pill">
                <Icon name="search" size={16} />
                <input
                  ref={mobileSearchInputRef}
                  type="search"
                  inputMode="search"
                  enterKeyHint="search"
                  className="cowork-page-mobile-search-input"
                  aria-label={mobileSearch.label}
                  placeholder={mobileSearch.placeholder}
                  value={mobileSearch.value}
                  onChange={(e) => mobileSearch.onChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      mobileSearch.onChange("");
                      setMobileSearchOpen(false);
                    }
                  }}
                />
                {mobileSearch.value ? (
                  <button
                    type="button"
                    className="cowork-page-mobile-search-clear"
                    aria-label="검색어 지우기"
                    onClick={() => {
                      mobileSearch.onChange("");
                      mobileSearchInputRef.current?.focus();
                    }}
                  >
                    <Icon name="close" size={13} />
                  </button>
                ) : null}
              </div>
              <button
                type="button"
                className="cowork-page-mobile-search-cancel"
                onClick={() => {
                  mobileSearch.onChange("");
                  setMobileSearchOpen(false);
                }}
              >
                취소
              </button>
            </div>
          ) : null}
        </header>

      <div
        className="cowork-page-scroll"
        onScroll={(e) => {
          const next = e.currentTarget.scrollTop > 4;
          if (next !== scrolled) setScrolled(next);
        }}
      >
        {backdrop ? (
          <div className="cowork-page-backdrop" aria-hidden="true">
            {backdrop}
          </div>
        ) : null}

        <div className="cowork-page-scroll-body">
          {hasToolbar ? (
            <div className="cowork-page-toolbar-wrap">
              <div className="cowork-page-toolbar">
                <div className="cowork-page-toolbar-views">{views}</div>
                {tools ? (
                  <>
                    <div className="cowork-page-toolbar-tools cowork-page-toolbar-tools-desktop">
                      {tools}
                    </div>
                    <div className="cowork-page-toolbar-filter-trigger">
                      <button
                        type="button"
                        className="cowork-toolbar-filter-btn"
                        data-active={mobileToolsOpen || toolsActive ? "" : undefined}
                        aria-label={mobileToolsOpen ? "검색 및 필터 닫기" : "검색 및 필터 열기"}
                        aria-expanded={mobileToolsOpen}
                        onClick={() => setMobileToolsOpen((prev) => !prev)}
                      >
                        <Icon name="filter" size={15} />
                        {toolsActive ? (
                          <span className="cowork-toolbar-filter-dot" aria-hidden="true" />
                        ) : null}
                      </button>
                    </div>
                  </>
                ) : null}
              </div>

              {tools && mobileToolsOpen ? (
                <div className="cowork-page-toolbar-mobile-panel">
                  <div className="cowork-page-toolbar-tools cowork-page-toolbar-tools-mobile">
                    {tools}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {below ? <div className="cowork-page-below">{below}</div> : null}

            <div
              className="cowork-page-inner"
              style={maxWidth === "full" ? { maxWidth: "none" } : { maxWidth: `${maxWidth}px` }}
            >
              {description ? <p className="cowork-page-caption">{description}</p> : null}
              {children}
            </div>
          </div>
        </div>
      </div>
    </PageMobileSearchContext.Provider>
  );
}
