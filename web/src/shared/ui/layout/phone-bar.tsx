import { useRef, type RefObject } from "react";
import { Link } from "@tanstack/react-router";
import { Avatar, Badge, BottomSheet, Button, Divider } from "@haekii-studio/ui-react";
import { Icon } from "@/shared/ui/icon";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import type { UserView } from "@/shared/api/types";
import { getRoleLabel, isAdminRole } from "@/shared/lib/permissions";
import {
  ACCOUNT_NAV_ITEMS,
  ADMIN_NAV_ITEMS,
  WORKSPACE_NAV_ITEMS,
  isNavItemActive,
} from "./nav";

interface PhoneBarProps {
  pathname: string;
  user: UserView;
  floating?: boolean;
  sheetRef?: RefObject<HTMLDialogElement | null>;
  onOpenSearch: () => void;
  onLogout: () => Promise<void>;
}

/**
 * 모바일 전용 하단 떠 있는 막대(PhoneBar) + 전체 메뉴 바텀 시트.
 * floating=false일 때는 하단 바를 띄우지 않고 전체 메뉴 바텀 시트만 유지합니다(채팅 화면 등).
 */
export function PhoneBar({
  pathname,
  user,
  floating = true,
  sheetRef: externalSheetRef,
  onOpenSearch,
  onLogout,
}: PhoneBarProps) {
  const internalSheetRef = useRef<HTMLDialogElement>(null);
  const sheetRef = externalSheetRef ?? internalSheetRef;
  const { avatarStyle } = useDenTheme();
  const isAdmin = isAdminRole(user.role);
  const avatarSrc = avatarPresetDataUri({ style: avatarStyle, seed: user.email });

  const closeSheet = () => {
    sheetRef.current?.close();
  };

  return (
    <>
      {floating ? (
        <nav className="den-phone-bar-wrap" aria-label="모바일 하단 탐색">
          <div className="den-phone-pill">
            {WORKSPACE_NAV_ITEMS.filter((item) => item.to !== "/bots").map((item) => {
              const active = isNavItemActive(pathname, item);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  activeOptions={{ exact: Boolean(item.exact) }}
                  className="den-phone-tab"
                  aria-current={active ? "page" : undefined}
                >
                  <Icon name={item.icon} variant={active ? "duotone" : "linear"} size={20} />
                  <span>{item.shortLabel ?? item.label}</span>
                </Link>
              );
            })}
            <button
              type="button"
              className="den-phone-tab"
              onClick={() => sheetRef.current?.showModal()}
            >
              <Icon name="menu" size={20} />
              <span>메뉴</span>
            </button>
          </div>

          <button
            type="button"
            className="den-phone-search-btn"
            aria-label="빠른 검색 열기"
            onClick={onOpenSearch}
          >
            <Icon name="search" size={20} />
          </button>
        </nav>
      ) : null}

      <BottomSheet
        id="den-mobile-space-sheet"
        ref={sheetRef}
        label="전체 메뉴 및 계정"
      >
        <div className="den-sheet-body">
          <div className="den-sheet-profile">
            <Avatar src={avatarSrc} name={user.displayName} size="m" color="brand" />
            <div className="den-sheet-profile-meta">
              <div className="den-sheet-profile-name">{user.displayName}</div>
              <div className="den-muted den-mono">{user.email}</div>
            </div>
            <Badge color={isAdmin ? "brand" : "neutral"} variant="outlined" size="xs">
              {getRoleLabel(user.role)}
            </Badge>
          </div>

          <Divider decorative />

          {!floating ? (
            <>
              <div className="den-sheet-group">
                <div className="den-sheet-group-label">워크스페이스</div>
                {WORKSPACE_NAV_ITEMS.map((item) => {
                  const active = isNavItemActive(pathname, item);
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      activeOptions={{ exact: Boolean(item.exact) }}
                      className="den-sheet-link"
                      aria-current={active ? "page" : undefined}
                      onClick={closeSheet}
                    >
                      <Icon name={item.icon} variant={active ? "duotone" : "linear"} size={18} />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
                <button
                  type="button"
                  className="den-sheet-link"
                  style={{ border: 0, background: "transparent", width: "100%", textAlign: "start", cursor: "pointer", font: "inherit", color: "inherit" }}
                  onClick={() => {
                    closeSheet();
                    onOpenSearch();
                  }}
                >
                  <Icon name="search" size={18} />
                  <span>빠른 검색</span>
                </button>
              </div>
              <Divider decorative />
            </>
          ) : null}

          <div className="den-sheet-group">
            <div className="den-sheet-group-label">내 계정</div>
            {ACCOUNT_NAV_ITEMS.map((item) => {
              const active = isNavItemActive(pathname, item);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  activeOptions={{ exact: Boolean(item.exact) }}
                  className="den-sheet-link"
                  aria-current={active ? "page" : undefined}
                  onClick={closeSheet}
                >
                  <Icon name={item.icon} variant={active ? "duotone" : "linear"} size={18} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>

          {isAdmin ? (
            <>
              <Divider decorative />
              <div className="den-sheet-group">
                <div className="den-sheet-group-label">운영 · 관리</div>
                {ADMIN_NAV_ITEMS.map((item) => {
                  const active = isNavItemActive(pathname, item);
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      className="den-sheet-link"
                      aria-current={active ? "page" : undefined}
                      onClick={closeSheet}
                    >
                      <Icon name={item.icon} variant={active ? "duotone" : "linear"} size={18} />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </>
          ) : null}

          <Divider decorative />

          <Button
            variant="outlined"
            color="danger"
            size="m"
            start={<Icon name="lock" size={16} />}
            onClick={() => {
              closeSheet();
              void onLogout();
            }}
          >
            로그아웃
          </Button>
        </div>
      </BottomSheet>
    </>
  );
}
