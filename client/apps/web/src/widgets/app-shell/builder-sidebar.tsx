import { Link } from "@tanstack/react-router";
import { Divider } from "@haekii-studio/ui-react";
import { BUILDER_DOC_GROUPS, normalizeDocSectionId } from "@/features/builder";
import { Icon } from "@/shared/ui/icon";
import { PluginGridIcon } from "@/shared/ui/shell-icons";

interface BuilderSidebarProps {
  pathname: string;
  searchStr: string;
  canViewSources?: boolean;
}

/**
 * 에이전틱 빌더 전용 좌측 사이드바 (268px).
 * 가이드 영역을 4개 계층 그룹(시작하기 · 로컬 에이전트 · 플러그인 만들기 · 레퍼런스)으로 구성합니다.
 */
export function BuilderSidebar({
  pathname,
  searchStr,
  canViewSources = false,
}: BuilderSidebarProps) {
  const isHomeActive = pathname === "/builder" || pathname === "/builder/";
  const isSourcesActive =
    pathname === "/builder/sources" || pathname.startsWith("/builder/sources/");
  const isPluginsActive =
    pathname === "/builder/plugins" || pathname.startsWith("/builder/plugins/");
  const isTesterActive =
    pathname === "/builder/tester" || pathname.startsWith("/builder/tester/");
  const isDocsRoute = pathname === "/builder/docs" || pathname.startsWith("/builder/docs/");
  const activeDocSection = isDocsRoute
    ? normalizeDocSectionId(new URLSearchParams(searchStr).get("section"))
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

          {canViewSources ? (
            <Link
              to="/builder/sources"
              className={`cowork-sb-nav-item h-[32px] px-2.5 rounded-[8px] flex items-center gap-2.5 text-[13px] transition-colors ${
                isSourcesActive
                  ? "bg-surface-selected text-normal font-semibold"
                  : "text-quiet font-medium"
              }`}
              aria-current={isSourcesActive ? "page" : undefined}
            >
              <Icon
                name="git-branch"
                variant={isSourcesActive ? "duotone" : "linear"}
                size={16}
                className="shrink-0"
              />
              <span className="truncate">소스 연결</span>
            </Link>
          ) : null}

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
            <span className="truncate">플러그인</span>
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

        <div className="flex flex-col gap-3 pb-3" aria-label="가이드 메뉴">
          {BUILDER_DOC_GROUPS.map((group) => (
            <div key={group.id} className="flex flex-col gap-0.5">
              <div className="h-[24px] px-2.5 flex items-center text-[11.5px] font-semibold text-quiet">
                {group.label}
              </div>
              {group.items.map((item) => {
                const active = activeDocSection === item.id;
                return (
                  <Link
                    key={item.id}
                    to="/builder/docs/local-agents"
                    search={item.id === "local-agents" ? {} : { section: item.id }}
                    className={`cowork-sb-nav-item h-[30px] px-2.5 rounded-[8px] flex items-center text-[12.5px] transition-colors ${
                      active
                        ? "bg-surface-selected text-normal font-semibold"
                        : "text-quiet font-medium"
                    }`}
                    aria-current={active ? "page" : undefined}
                  >
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </nav>
  );
}
