import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { meQueryOptions } from "@/shared/api/cowork-api";
import { resolveHostAssetUrl } from "@/shared/api/host-connection";
import type { PublicBrandingView } from "@/shared/api/types";
import { hasPermission } from "@/shared/lib/permissions";
import { isDesktopRuntime, isLocalProvidersUiEnabled } from "@/shared/platform/runtime";
import { Icon } from "@/shared/ui/icon";
import {
  ACCOUNT_NAV_ITEMS,
  ADMIN_NAV_GROUPS,
  isNavItemActive,
  type NavGroup,
  type NavItem,
  type NavSpace,
} from "./nav";

interface SettingsShellProps {
  branding: PublicBrandingView;
  space: Exclude<NavSpace, "workspace">;
  pathname: string;
  searchStr: string;
  children: ReactNode;
}

function DefaultCoworkGlyph({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className="shrink-0"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="11" height="11" rx="3.5" fill="currentColor" />
      <rect
        x="10"
        y="10"
        width="11"
        height="11"
        rx="3.5"
        stroke="currentColor"
        strokeWidth="2"
        fill="var(--hkui-sys-color-surface-default)"
        fillOpacity="0.88"
      />
    </svg>
  );
}

/**
 * 관리자 · 개인 설정 공통 중앙 집중 설정 셸 (DESIGN.md §4 · ADR-0010).
 * - 데스크톱: 좌측 flex: 1 0 218px(#F4F4F5) 2그룹 내비게이션(하단 유저 독 미표시) | 우측 flex: 1 0 824px 760px 본문 + 64px × / ESC 레일.
 * - 모바일: 하단 PhoneBar 미표시, v2 페이지는 자체 플로팅 헤더를 사용하며 레거시 페이지는 오버레이 메뉴(4-0M)로 진입합니다.
 */
export function SettingsShell({
  branding,
  space,
  pathname,
  searchStr,
  children,
}: SettingsShellProps) {
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { data: me } = useQuery(meQueryOptions());

  const rawGroups: readonly NavGroup[] =
    space === "admin"
      ? ADMIN_NAV_GROUPS
      : [{ label: "내 설정", items: ACCOUNT_NAV_ITEMS }];

  const desktop = isDesktopRuntime();
  const localProviders = isLocalProvidersUiEnabled();
  const groups: readonly NavGroup[] = rawGroups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          (!item.desktopOnly || desktop) &&
          (!item.localProvidersOnly || localProviders) &&
          (!item.requiredPermission || hasPermission(me, item.requiredPermission)),
      ),
    }))
    .filter((group) => group.items.length > 0);

  const closeSettings = useCallback(() => {
    void navigate({ to: "/" });
  }, [navigate]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (event.defaultPrevented) return;
      if (document.querySelector("dialog[open]")) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (mobileMenuOpen) {
        setMobileMenuOpen(false);
        return;
      }
      closeSettings();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeSettings, mobileMenuOpen]);

  const renderDesktopItem = (item: NavItem) => {
    const key = item.id ?? item.to;
    const active = isNavItemActive(pathname, item, searchStr);
    const content = (
      <>
        <Icon
          name={item.icon}
          variant={active ? "duotone" : "linear"}
          size={18}
          className={active ? "text-normal" : "text-quiet"}
        />
        <span>{item.label}</span>
        {item.disabled && item.soonLabel ? (
          <span className="cowork-settings-nav-soon">{item.soonLabel}</span>
        ) : null}
      </>
    );

    if (item.disabled) {
      return (
        <span key={key} className="cowork-settings-nav-item" aria-disabled="true">
          {content}
        </span>
      );
    }

    return (
      <Link
        key={key}
        to={item.to}
        search={item.search as never}
        activeOptions={{ exact: Boolean(item.exact) }}
        className="cowork-settings-nav-item"
        aria-current={active ? "page" : undefined}
      >
        {content}
      </Link>
    );
  };

  const renderMobileItem = (item: NavItem) => {
    const key = item.id ?? item.to;
    const active = isNavItemActive(pathname, item, searchStr);
    const content = (
      <>
        <Icon
          name={item.icon}
          variant={active ? "duotone" : "linear"}
          size={19}
          className="text-quiet shrink-0"
        />
        <span className="truncate">{item.label}</span>
        <span className="cowork-settings-mobile-row-end" aria-hidden="true">
          {item.disabled && item.soonLabel ? (
            <span className="cowork-settings-nav-soon">{item.soonLabel}</span>
          ) : (
            <Icon name="chevron-right" size={16} />
          )}
        </span>
      </>
    );

    if (item.disabled) {
      return (
        <span key={key} className="cowork-settings-mobile-row" aria-disabled="true">
          {content}
        </span>
      );
    }

    return (
      <Link
        key={key}
        to={item.to}
        search={item.search as never}
        activeOptions={{ exact: Boolean(item.exact) }}
        className="cowork-settings-mobile-row"
        aria-current={active ? "page" : undefined}
        onClick={() => setMobileMenuOpen(false)}
      >
        {content}
      </Link>
    );
  };

  return (
    <div className="cowork-settings-shell" data-space={space}>
      <aside
        className="cowork-settings-nav"
        aria-label={space === "admin" ? "설정 내비게이션" : "계정 설정 메뉴"}
      >
        <div className="cowork-settings-nav-inner">
          <div className="cowork-settings-brand" title={branding.name}>
            {branding.hasCustomLogo ? (
              <img
                src={resolveHostAssetUrl(branding.logoUrl)}
                alt=""
                className="w-5 h-5 rounded-[4px] object-contain shrink-0"
              />
            ) : (
              <DefaultCoworkGlyph size={20} />
            )}
            <span className="truncate">{branding.name}</span>
          </div>

          {groups.map((group) => (
            <div key={group.label}>
              <div className="cowork-settings-nav-divider" role="separator" />
              <nav className="cowork-settings-nav-group" aria-label={`${group.label} 설정`}>
                <div className="cowork-settings-nav-group-label">{group.label}</div>
                {group.items.map(renderDesktopItem)}
              </nav>
            </div>
          ))}
        </div>
      </aside>

      <div className="cowork-settings-mobile-bar">
        <button
          type="button"
          className="cowork-liquid-glass-btn"
          aria-label="설정 목록 열기"
          onClick={() => setMobileMenuOpen(true)}
        >
          <Icon name="arrow-left" size={17} />
        </button>
        <button
          type="button"
          className="cowork-liquid-glass-btn"
          aria-label="설정 닫기"
          onClick={closeSettings}
        >
          <Icon name="close" size={17} />
        </button>
      </div>

      {mobileMenuOpen ? (
        <div
          className="cowork-settings-mobile-menu"
          role="dialog"
          aria-modal="true"
          aria-label="설정 메뉴"
        >
          <div className="cowork-settings-mobile-menu-head">
            <h2 className="cowork-settings-mobile-menu-title">
              {space === "admin" ? "설정" : "내 설정"}
            </h2>
            <button
              type="button"
              className="cowork-liquid-glass-btn"
              aria-label="설정 닫기"
              onClick={closeSettings}
            >
              <Icon name="close" size={17} />
            </button>
          </div>

          {groups.map((group) => (
            <div key={group.label} className="cowork-settings-mobile-group">
              <div className="cowork-settings-mobile-group-label">{group.label}</div>
              <div className="cowork-settings-mobile-card">{group.items.map(renderMobileItem)}</div>
            </div>
          ))}
        </div>
      ) : null}

      <main id="cowork-main-content" tabIndex={-1} className="cowork-settings-content">
        <div className="cowork-settings-stage">
          <div className="cowork-settings-column" data-hkui-transition-content="">
            {children}
          </div>
          <div className="cowork-settings-escape-rail">
            <button
              type="button"
              className="cowork-liquid-glass-btn"
              aria-label="설정 닫기"
              onClick={closeSettings}
            >
              <Icon name="close" size={17} />
            </button>
            <span className="cowork-settings-escape-hint" aria-hidden="true">
              ESC
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}
