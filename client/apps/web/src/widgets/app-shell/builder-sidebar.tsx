import { Link } from "@tanstack/react-router";
import { Divider } from "@haekii-studio/ui-react";
import { Icon, type IconName } from "@/shared/ui/icon";
import { PluginGridIcon } from "@/shared/ui/shell-icons";

interface BuilderSidebarProps {
  pathname: string;
  searchStr: string;
}

const GUIDE_LINKS: ReadonlyArray<{
  section: "getting-started" | "local-agents" | "build-plugin" | "reference";
  label: string;
  icon: IconName;
}> = [
  { section: "getting-started", label: "시작하기", icon: "sparkles" },
  { section: "local-agents", label: "로컬 에이전트 연결", icon: "plug" },
  { section: "build-plugin", label: "플러그인 만들기", icon: "layers" },
  { section: "reference", label: "규격 레퍼런스", icon: "document" },
];

/**
 * 에이전틱 빌더 전용 좌측 사이드바 (268px).
 * 하단 UserDock 및 리사이저는 AppShell이 공통으로 렌더링합니다.
 */
export function BuilderSidebar({ pathname, searchStr }: BuilderSidebarProps) {
  const isHomeActive = pathname === "/builder" || pathname === "/builder/";
  const isPluginsActive =
    pathname === "/builder/plugins" || pathname.startsWith("/builder/plugins/");
  const isTesterActive =
    pathname === "/builder/tester" || pathname.startsWith("/builder/tester/");
  const isDocsRoute = pathname === "/builder/docs" || pathname.startsWith("/builder/docs/");
  const activeDocSection = isDocsRoute
    ? new URLSearchParams(searchStr).get("section") || "local-agents"
    : null;

  return (
    <nav className="cowork-ws-sidebar" aria-label="빌더 사이드바">
      <div className="flex-1 min-h-0 cowork-sb-scroll flex flex-col gap-3 pt-1.5">
        <Link
          to="/"
          className="cowork-sb-nav-item h-[32px] px-2.5 rounded-[8px] flex items-center gap-2 text-[13px] font-medium text-quiet transition-colors"
        >
          <Icon name="arrow-left" size={16} className="shrink-0" />
          <span className="truncate">워크스페이스로</span>
        </Link>

        <div className="flex flex-col gap-0.5" aria-label="빌더 메뉴">
          <Link
            to="/builder"
            activeOptions={{ exact: true }}
            className={`cowork-sb-nav-item h-[32px] px-2.5 rounded-[8px] flex items-center gap-2.5 text-[13px] transition-colors ${
              isHomeActive
                ? "bg-surface-selected text-normal font-semibold"
                : "text-quiet font-medium"
            }`}
            aria-current={isHomeActive ? "page" : undefined}
          >
            <Icon
              name="home"
              variant={isHomeActive ? "duotone" : "linear"}
              size={16}
              className="shrink-0"
            />
            <span className="truncate">홈</span>
          </Link>

          <Link
            to="/builder/plugins"
            className={`cowork-sb-nav-item h-[32px] px-2.5 rounded-[8px] flex items-center gap-2.5 text-[13px] transition-colors ${
              isPluginsActive
                ? "bg-surface-selected text-normal font-semibold"
                : "text-quiet font-medium"
            }`}
            aria-current={isPluginsActive ? "page" : undefined}
          >
            <PluginGridIcon size={16} className="shrink-0" />
            <span className="truncate">내 플러그인</span>
          </Link>

          <Link
            to="/builder/tester"
            className={`cowork-sb-nav-item h-[32px] px-2.5 rounded-[8px] flex items-center gap-2.5 text-[13px] transition-colors ${
              isTesterActive
                ? "bg-surface-selected text-normal font-semibold"
                : "text-quiet font-medium"
            }`}
            aria-current={isTesterActive ? "page" : undefined}
          >
            <Icon
              name="workflow"
              variant={isTesterActive ? "duotone" : "linear"}
              size={16}
              className="shrink-0"
            />
            <span className="truncate">연결 테스트</span>
          </Link>
        </div>

        <div className="px-2 my-0.5 shrink-0">
          <Divider />
        </div>

        <div className="flex flex-col gap-0.5" aria-label="가이드 메뉴">
          <div className="h-[26px] px-2.5 mb-0.5 flex items-center text-[12px] font-medium text-quiet">
            가이드
          </div>
          {GUIDE_LINKS.map((item) => {
            const active = activeDocSection === item.section;
            return (
              <Link
                key={item.section}
                to="/builder/docs/local-agents"
                search={{ section: item.section }}
                className={`cowork-sb-nav-item h-[32px] px-2.5 rounded-[8px] flex items-center gap-2.5 text-[13px] transition-colors ${
                  active
                    ? "bg-surface-selected text-normal font-semibold"
                    : "text-quiet font-medium"
                }`}
                aria-current={active ? "page" : undefined}
              >
                <Icon
                  name={item.icon}
                  variant={active ? "duotone" : "linear"}
                  size={16}
                  className="shrink-0"
                />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
