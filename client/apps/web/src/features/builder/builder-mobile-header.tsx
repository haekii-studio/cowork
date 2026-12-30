import { Link, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { meQueryOptions } from "@/shared/api/cowork-api";
import { canViewBuilderSources } from "@/shared/lib/permissions";
import { Icon } from "@/shared/ui/icon";

const MOBILE_BUILDER_LINKS = [
  { to: "/builder" as const, label: "홈", exact: true, requiresSources: false },
  { to: "/builder/sources" as const, label: "소스 연결", exact: false, requiresSources: true },
  { to: "/builder/plugins" as const, label: "플러그인", exact: false, requiresSources: false },
  { to: "/builder/tester" as const, label: "연결 테스트", exact: false, requiresSources: false },
  { to: "/builder/docs/local-agents" as const, label: "가이드", exact: false, requiresSources: false },
] as const;

/**
 * 모바일(md 미만) 빌더 전용 상단 보조 내비게이션.
 * 데스크톱 사이드바 대신 워크스페이스 복귀 버튼과 빠른 전환 링크를 제공합니다.
 */
export function BuilderMobileHeader() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { data: user } = useQuery(meQueryOptions());
  const canViewSources = canViewBuilderSources(user);

  const visibleLinks = MOBILE_BUILDER_LINKS.filter(
    (item) => !item.requiresSources || canViewSources,
  );

  return (
    <div className="md:hidden border-b border-surface bg-surface shrink-0">
      <div className="h-11 px-3 flex items-center justify-between gap-2">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-quiet hover:text-normal transition-colors"
          aria-label="워크스페이스로 돌아가기"
        >
          <Icon name="arrow-left" size={16} />
          <span>워크스페이스</span>
        </Link>
        <span className="text-[13.5px] font-semibold tracking-[-0.02em] text-normal">
          Cowork 빌더
        </span>
        <span className="w-16" aria-hidden="true" />
      </div>

      <nav
        aria-label="모바일 빌더 메뉴"
        className="flex items-center gap-1 px-3 pb-2 overflow-x-auto no-scrollbar"
      >
        {visibleLinks.map((item) => {
          const active = item.exact
            ? pathname === item.to || pathname === `${item.to}/`
            : pathname === item.to || pathname.startsWith(`${item.to}/`);
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`h-7 px-3 rounded-full text-[12px] font-medium inline-flex items-center whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? "bg-surface-selected text-normal"
                  : "text-quiet hover:text-normal hover:bg-surface-lowered"
              }`}
              aria-current={active ? "page" : undefined}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
