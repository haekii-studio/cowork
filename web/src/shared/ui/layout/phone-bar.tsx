import { useEffect, useMemo, useState, type RefObject } from "react";
import { Link } from "@tanstack/react-router";
import { Avatar, Badge, Button, Divider } from "@haekii-studio/ui-react";
import { avatarPresetDataUri } from "@haekii-studio/ui/assets/avatars";
import { useDenTheme } from "@/app/providers/theme-store";
import type { AdminAppNavItemView, UserView } from "@/shared/api/types";
import { getRoleLabel, isAdminRole } from "@/shared/lib/permissions";
import { Icon, type IconName } from "@/shared/ui/icon";
import {
  ACCOUNT_NAV_ITEMS,
  ADMIN_NAV_GROUPS,
  NOTIFICATIONS_NAV_ITEM,
  WORKSPACE_NAV_ITEMS,
  findNavItemByPathname,
  getSearchableNavItems,
  isNavItemActive,
  spaceOf,
  type DenNavPath,
  type NavItem,
  type NavSpace,
} from "./nav";

interface PhoneBarProps {
  pathname: string;
  user: UserView;
  floating?: boolean;
  sheetRef?: RefObject<HTMLDialogElement | null>;
  adminNavApps?: readonly AdminAppNavItemView[];
  unreadNotificationCount?: number;
  onOpenSearch: () => void;
  onLogout: () => Promise<void>;
}

interface PhoneTabsState {
  slots: [DenNavPath, DenNavPath, DenNavPath];
  lastUsed: Partial<Record<DenNavPath, number>>;
  seq: number;
}

const PHONE_TABS_KEY = "den:mobile:phone-tabs:v3";
const DEFAULT_SLOTS: readonly [DenNavPath, DenNavPath, DenNavPath] = [
  "/notifications",
  "/messages",
  "/explore",
];

function createDefaultState(): PhoneTabsState {
  // 초기 진입 시 알림(좌측 1번)·메시지·탐색 순으로 배치하며, 딥링크 시 탐색 자리부터 LRU 교체됩니다.
  return {
    slots: [...DEFAULT_SLOTS] as [DenNavPath, DenNavPath, DenNavPath],
    lastUsed: {
      "/notifications": 3,
      "/messages": 2,
      "/explore": 1,
    },
    seq: 3,
  };
}

function readStoredPhoneTabs(): PhoneTabsState {
  try {
    const raw = localStorage.getItem(PHONE_TABS_KEY);
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw) as Partial<PhoneTabsState>;
    if (
      Array.isArray(parsed.slots) &&
      parsed.slots.length === 3 &&
      typeof parsed.seq === "number" &&
      parsed.lastUsed &&
      typeof parsed.lastUsed === "object"
    ) {
      return {
        slots: [
          parsed.slots[0] as DenNavPath,
          parsed.slots[1] as DenNavPath,
          parsed.slots[2] as DenNavPath,
        ],
        lastUsed: parsed.lastUsed,
        seq: parsed.seq,
      };
    }
  } catch {
    // 저장소 접근 불가·손상 시 기본 상태로 복구합니다.
  }
  return createDefaultState();
}

function savePhoneTabs(state: PhoneTabsState): void {
  try {
    localStorage.setItem(PHONE_TABS_KEY, JSON.stringify(state));
  } catch {
    // 저장소 쓰기 불가 환경에서는 메모리 상태만 유지합니다.
  }
}

/**
 * 자리 유지 최근 방문(In-Place LRU) 3칸 계산:
 * - 이미 3칸 안에 있는 페이지면 순서를 바꾸지 않고 최근 방문 시각만 갱신합니다(탭 점프 방지).
 * - 3칸 밖에 있는 페이지면 가장 오래 방문하지 않은 1칸만 그 자리에서 교체해 현재 페이지를 항상 표시합니다.
 */
function resolvePhoneTabs(
  prev: PhoneTabsState,
  activePath: DenNavPath | undefined,
  allowedMap: Map<DenNavPath, NavItem>,
): PhoneTabsState {
  const sanitized = [...prev.slots] as [DenNavPath, DenNavPath, DenNavPath];
  const seen = new Set<DenNavPath>();

  for (let i = 0; i < 3; i++) {
    const candidate = sanitized[i]!;
    if (!allowedMap.has(candidate) || seen.has(candidate)) {
      const fallback = DEFAULT_SLOTS.find((p) => allowedMap.has(p) && !seen.has(p)) ?? "/messages";
      sanitized[i] = fallback;
      seen.add(fallback);
    } else {
      seen.add(candidate);
    }
  }

  if (!activePath || !allowedMap.has(activePath)) {
    const unchanged =
      sanitized[0] === prev.slots[0] &&
      sanitized[1] === prev.slots[1] &&
      sanitized[2] === prev.slots[2];
    return unchanged ? prev : { ...prev, slots: sanitized };
  }

  const existingIndex = sanitized.indexOf(activePath);
  const nextSeq = prev.seq + 1;
  const nextLastUsed: Partial<Record<DenNavPath, number>> = {
    ...prev.lastUsed,
    [activePath]: nextSeq,
  };

  if (existingIndex !== -1) {
    // 이미 표시 중인 페이지가 직전 마지막 방문과 같다면 불필요한 상태 갱신을 생략합니다.
    const maxUsed = Math.max(
      prev.lastUsed[sanitized[0]] ?? 0,
      prev.lastUsed[sanitized[1]] ?? 0,
      prev.lastUsed[sanitized[2]] ?? 0,
    );
    const currentUsed = prev.lastUsed[activePath] ?? 0;
    const slotsSame =
      sanitized[0] === prev.slots[0] &&
      sanitized[1] === prev.slots[1] &&
      sanitized[2] === prev.slots[2];
    if (slotsSame && currentUsed === maxUsed && currentUsed > 0) {
      return prev;
    }
    return {
      slots: sanitized,
      lastUsed: nextLastUsed,
      seq: nextSeq,
    };
  }

  let victimIndex = 0;
  let oldestUsed = prev.lastUsed[sanitized[0]] ?? 0;
  for (let i = 1; i < 3; i++) {
    const used = prev.lastUsed[sanitized[i]!] ?? 0;
    if (used < oldestUsed) {
      oldestUsed = used;
      victimIndex = i;
    }
  }

  sanitized[victimIndex] = activePath;
  return {
    slots: sanitized,
    lastUsed: nextLastUsed,
    seq: nextSeq,
  };
}

interface SpaceMeta {
  readonly id: NavSpace;
  readonly label: string;
  readonly icon: IconName;
}

function DualChevron({ size = 13 }: { size?: number }) {
  return (
    <span className="den-phone-dual-chevron" aria-hidden="true">
      <Icon name="chevron-up" size={size} />
      <Icon name="chevron-down" size={size} />
    </span>
  );
}

/**
 * 모바일 전용 하단 떠 있는 막대(PhoneBar) + 막대 너비 그대로 위로 펼쳐지는 공간 전환 메뉴.
 * - 앞 3칸은 자리 유지 LRU 방식으로 동적 구성되어 현재 페이지가 항상 표시됩니다.
 * - 4번째 칸 '더보기'를 누르면 하단 막대 자리에서 같은 너비로 위로 펼쳐지며, 우측 검색 원(동일 높이 56px)은 유지됩니다.
 */
export function PhoneBar({
  pathname,
  user,
  floating = true,
  adminNavApps = [],
  unreadNotificationCount = 0,
  onOpenSearch,
  onLogout,
}: PhoneBarProps) {
  const { avatarStyle } = useDenTheme();
  const isAdmin = isAdminRole(user.role);
  const avatarSrc = avatarPresetDataUri({ style: avatarStyle, seed: user.id });

  const allowedMap = useMemo(() => {
    const map = new Map<DenNavPath, NavItem>();
    for (const item of getSearchableNavItems(isAdmin)) {
      map.set(item.to, item);
    }
    return map;
  }, [isAdmin]);

  const activeNavItem = useMemo(
    () => findNavItemByPathname(pathname, isAdmin),
    [pathname, isAdmin],
  );

  const [storedTabs, setStoredTabs] = useState<PhoneTabsState>(readStoredPhoneTabs);
  const resolvedTabs = resolvePhoneTabs(storedTabs, activeNavItem?.to, allowedMap);

  if (resolvedTabs !== storedTabs) {
    setStoredTabs(resolvedTabs);
  }

  useEffect(() => {
    savePhoneTabs(resolvedTabs);
  }, [resolvedTabs]);

  const spaces = useMemo<readonly SpaceMeta[]>(() => {
    const base: SpaceMeta[] = [
      { id: "workspace", label: "워크스페이스", icon: "shapes" },
      { id: "account", label: "내 계정", icon: "user" },
    ];
    if (isAdmin) {
      base.push({ id: "admin", label: "운영 · 관리", icon: "shield" });
    }
    return base;
  }, [isAdmin]);

  const [openedForPathname, setOpenedForPathname] = useState<string | null>(null);
  const [shownSpaceId, setShownSpaceId] = useState<NavSpace>(() => spaceOf(pathname));
  const moreOpen = openedForPathname === pathname;

  useEffect(() => {
    if (!moreOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenedForPathname(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [moreOpen]);

  if (!floating) {
    return null;
  }

  const slotItems = resolvedTabs.slots
    .map((path) => allowedMap.get(path))
    .filter((item): item is NavItem => Boolean(item));

  const currentSpace = spaces.find((sp) => sp.id === shownSpaceId) ?? spaces[0]!;
  const nextSpace = spaces[(spaces.indexOf(currentSpace) + 1) % spaces.length]!;

  const openMore = () => {
    setShownSpaceId(spaceOf(pathname));
    setOpenedForPathname(pathname);
  };

  const closeMore = () => {
    setOpenedForPathname(null);
  };

  const cycleSpace = () => {
    setShownSpaceId(nextSpace.id);
  };

  return (
    <>
      {moreOpen ? (
        <div
          className="den-phone-more-backdrop"
          aria-hidden="true"
          onPointerDown={(event) => {
            event.preventDefault();
            closeMore();
          }}
          onClick={closeMore}
        />
      ) : null}

      <nav className="den-phone-bar-wrap" aria-label="모바일 하단 탐색">
        <div className="den-phone-bar-anchor">
          {moreOpen ? (
            <div
              className="den-phone-more-sheet"
              role="dialog"
              aria-modal="true"
              aria-label={`${currentSpace.label} 메뉴`}
            >
              <div className="den-phone-more-head">
                <button
                  type="button"
                  className="den-phone-space-switcher"
                  aria-label={`${currentSpace.label} 메뉴, ${nextSpace.label}(으)로 전환`}
                  onClick={cycleSpace}
                >
                  <Icon name={currentSpace.icon} variant="duotone" size={18} />
                  <span className="den-phone-space-label">{currentSpace.label}</span>
                  <DualChevron size={11} />
                </button>

                <div className="den-row" style={{ gap: "4px" }}>
                  <button
                    type="button"
                    className="den-phone-more-avatar-btn"
                    data-active={currentSpace.id === "account" ? "" : undefined}
                    aria-label="내 계정 및 로그아웃 보기"
                    onClick={() =>
                      setShownSpaceId((prev) => (prev === "account" ? spaceOf(pathname) : "account"))
                    }
                  >
                    <Avatar src={avatarSrc} name={user.displayName} size="s" color="brand" />
                  </button>
                  <button
                    type="button"
                    className="den-phone-more-close-btn"
                    aria-label="더보기 메뉴 닫기"
                    onClick={closeMore}
                  >
                    <Icon name="close" size={17} />
                  </button>
                </div>
              </div>

              <Divider decorative />

              <div className="den-phone-more-list">
                {currentSpace.id === "workspace" ? (
                  <>
                    {WORKSPACE_NAV_ITEMS.map((item) => {
                      const active = isNavItemActive(pathname, item);
                      return (
                        <Link
                          key={item.to}
                          to={item.to}
                          activeOptions={{ exact: Boolean(item.exact) }}
                          className="den-phone-more-item"
                          aria-current={active ? "page" : undefined}
                          onClick={closeMore}
                        >
                          <Icon name={item.icon} variant={active ? "duotone" : "linear"} size={19} />
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                    <Link
                      to={NOTIFICATIONS_NAV_ITEM.to}
                      className="den-phone-more-item"
                      aria-current={pathname === "/notifications" ? "page" : undefined}
                      onClick={closeMore}
                    >
                      <Icon
                        name="bell"
                        variant={
                          pathname === "/notifications" || unreadNotificationCount > 0
                            ? "duotone"
                            : "linear"
                        }
                        size={19}
                      />
                      <span>{NOTIFICATIONS_NAV_ITEM.label}</span>
                      {unreadNotificationCount > 0 ? (
                        <Badge
                          color="brand"
                          variant="filled"
                          size="xs"
                          style={{ marginInlineStart: "auto" }}
                        >
                          {unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}
                        </Badge>
                      ) : null}
                    </Link>
                  </>
                ) : currentSpace.id === "account" ? (
                  <>
                    <div className="den-phone-more-profile">
                      <div className="den-phone-more-profile-meta">
                        <span className="den-phone-more-profile-name">{user.displayName}</span>
                        <span className="den-phone-more-profile-email den-mono">{user.email}</span>
                      </div>
                      <Badge color={isAdmin ? "brand" : "neutral"} variant="outlined" size="xs">
                        {getRoleLabel(user.role)}
                      </Badge>
                    </div>
                    {ACCOUNT_NAV_ITEMS.map((item) => {
                      const active = isNavItemActive(pathname, item);
                      return (
                        <Link
                          key={item.to}
                          to={item.to}
                          activeOptions={{ exact: Boolean(item.exact) }}
                          className="den-phone-more-item"
                          aria-current={active ? "page" : undefined}
                          onClick={closeMore}
                        >
                          <Icon name={item.icon} variant={active ? "duotone" : "linear"} size={19} />
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                    <div className="den-phone-more-foot">
                      <Button
                        variant="outlined"
                        color="danger"
                        size="s"
                        start={<Icon name="logout" size={15} />}
                        onClick={() => {
                          closeMore();
                          void onLogout();
                        }}
                      >
                        로그아웃
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    {ADMIN_NAV_GROUPS.map((group, groupIdx) => (
                      <div key={group.label} className="den-phone-more-group">
                        {groupIdx > 0 ? <div className="den-phone-more-group-sep" aria-hidden="true" /> : null}
                        <div className="den-phone-more-group-label">{group.label}</div>
                        {group.items.map((item) => {
                          const active = isNavItemActive(pathname, item);
                          return (
                            <Link
                              key={item.to}
                              to={item.to}
                              className="den-phone-more-item"
                              aria-current={active ? "page" : undefined}
                              onClick={closeMore}
                            >
                              <Icon name={item.icon} variant={active ? "duotone" : "linear"} size={19} />
                              <span>{item.label}</span>
                            </Link>
                          );
                        })}
                      </div>
                    ))}
                    {adminNavApps.length > 0 ? (
                      <div className="den-phone-more-group">
                        <div className="den-phone-more-group-sep" aria-hidden="true" />
                        <div className="den-phone-more-group-label">설치된 앱 관리</div>
                        {adminNavApps.map((app) => {
                          const targetPath = `/admin/apps/${app.slug}`;
                          const active =
                            pathname === targetPath || pathname.startsWith(`${targetPath}/`);
                          return (
                            <Link
                              key={app.slug}
                              to="/admin/apps/$slug"
                              params={{ slug: app.slug }}
                              className="den-phone-more-item"
                              aria-current={active ? "page" : undefined}
                              onClick={closeMore}
                            >
                              <Icon name="grid" variant={active ? "duotone" : "linear"} size={19} />
                              <span>{app.title}</span>
                            </Link>
                          );
                        })}
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          ) : null}

          <div
            className="den-phone-pill"
            data-hkui-transition-pin="bar"
            data-hidden={moreOpen ? "" : undefined}
          >
            {slotItems.map((item) => {
              const active = isNavItemActive(pathname, item);
              const showNotifBadge = item.to === "/notifications" && unreadNotificationCount > 0;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  activeOptions={{ exact: Boolean(item.exact) }}
                  className="den-phone-tab"
                  aria-current={active ? "page" : undefined}
                  aria-label={
                    showNotifBadge
                      ? `${item.label} (안 읽음 ${unreadNotificationCount}건)`
                      : undefined
                  }
                >
                  <span className="den-phone-tab-icon-wrap" aria-hidden="true">
                    <Icon
                      name={item.icon}
                      variant={active || showNotifBadge ? "duotone" : "linear"}
                      size={20}
                    />
                    {showNotifBadge ? (
                      <span className="den-phone-tab-badge">
                        {unreadNotificationCount > 9 ? "9+" : unreadNotificationCount}
                      </span>
                    ) : null}
                  </span>
                  <span className="den-phone-tab-label">{item.shortLabel ?? item.label}</span>
                </Link>
              );
            })}
            <button
              type="button"
              className="den-phone-tab"
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              aria-label="더보기 메뉴 열기"
              onClick={openMore}
            >
              <DualChevron size={12} />
              <span className="den-phone-tab-label">더보기</span>
            </button>
          </div>
        </div>

        <button
          type="button"
          className="den-phone-search-btn"
          data-hkui-transition-pin="action"
          aria-label="빠른 검색 열기"
          onClick={() => {
            closeMore();
            onOpenSearch();
          }}
        >
          <Icon name="search" size={20} />
        </button>
      </nav>
    </>
  );
}
