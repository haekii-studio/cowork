import { Link } from "@tanstack/react-router";
import { Icon } from "@/shared/ui/icon";
import type { IconName } from "@/shared/config/icons";

interface PhoneBarProps {
  pathname: string;
  floating?: boolean;
  unreadNotificationCount?: number;
}

interface MobileTabDef {
  id: string;
  to: "/messages" | "/inbox" | "/org" | "/explore";
  label: string;
  icon: IconName;
  match: (pathname: string) => boolean;
}

const MOBILE_TABS: readonly MobileTabDef[] = [
  {
    id: "chat",
    to: "/messages",
    label: "대화",
    icon: "chat-round",
    match: (p) => p === "/" || p === "/messages" || p.startsWith("/messages/"),
  },
  {
    id: "inbox",
    to: "/inbox",
    label: "받은함",
    icon: "bell",
    match: (p) => p === "/inbox" || p === "/notifications",
  },
  {
    id: "org",
    to: "/org",
    label: "조직",
    icon: "sprout",
    match: (p) => p === "/org" || p.startsWith("/org/"),
  },
  {
    id: "apps",
    to: "/explore",
    label: "제품",
    icon: "widget-4",
    match: (p) => p === "/explore" || p.startsWith("/apps/"),
  },
];

/**
 * UI v2 모바일 하단 4탭 플로팅 리퀴드 글래스 PhoneBar (`대화 · 받은함 · 조직 · 제품`).
 */
export function PhoneBar({
  pathname,
  floating = true,
  unreadNotificationCount = 0,
}: PhoneBarProps) {
  if (!floating) {
    return null;
  }

  return (
    <div className="cowork-phone-bar-wrap" data-hkui-transition-pin="bar">
      <nav className="cowork-phone-bar" aria-label="모바일 하단 내비게이션">
        {MOBILE_TABS.map((tab) => {
          const active = tab.match(pathname);
          const showDot = tab.id === "inbox" && unreadNotificationCount > 0;
          return (
            <Link
              key={tab.id}
              to={tab.to}
              className="cowork-phone-tab"
              aria-current={active ? "page" : undefined}
              aria-label={
                showDot
                  ? `${tab.label} (읽지 않음 ${unreadNotificationCount}건)`
                  : tab.label
              }
            >
              <span className="relative inline-flex" aria-hidden="true">
                <Icon
                  name={tab.icon}
                  variant={active ? "duotone" : "linear"}
                  size={19}
                />
                {showDot ? (
                  <span className="absolute -top-[1px] -right-[2px] w-[6px] h-[6px] rounded-full bg-danger" />
                ) : null}
              </span>
              <span className="text-[10.5px] leading-[13px] font-medium">
                {tab.label}
              </span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
