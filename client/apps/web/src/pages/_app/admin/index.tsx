import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useWorkspaceBranding } from "@/shared/model/branding-sync";
import { meQueryOptions } from "@/shared/api/fellow-api";
import { hasPermission } from "@/shared/lib/permissions";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { Icon } from "@/shared/ui/icon";
import { ADMIN_NAV_GROUPS, type NavItem } from "@/shared/ui/layout/nav";
import { FellowBrandMark } from "@/shared/ui/shell-icons";

export const Route = createFileRoute("/_app/admin/")({
  component: AdminSettingsIndexPage,
});

/**
 * 4-0M. 관리자 · 설정 목록 · 모바일 (/admin).
 * 데스크톱은 첫 메뉴(/admin/branding)로 이동하고, 모바일은 하단 PhoneBar 없는 순백 그룹 카드 메뉴를 렌더합니다.
 */
function AdminSettingsIndexPage() {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const branding = useWorkspaceBranding();
  const { data: me } = useQuery(meQueryOptions());

  const visibleGroups = ADMIN_NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) => !item.requiredPermission || hasPermission(me, item.requiredPermission),
    ),
  })).filter((group) => group.items.length > 0);

  useEffect(() => {
    if (!isMobile) {
      void navigate({ to: "/admin/branding", replace: true });
    }
  }, [isMobile, navigate]);

  if (!isMobile) {
    return null;
  }

  const handleClose = () => {
    void navigate({ to: "/" });
  };

  const renderRow = (item: NavItem) => {
    const key = item.id ?? item.to;
    const inner = (
      <>
        <div className="flex items-center gap-3 min-w-0">
          <Icon name={item.icon} variant="linear" size={19} className="text-quiet shrink-0" />
          <span className="text-[15px] leading-5 font-medium text-normal truncate">
            {item.label}
          </span>
        </div>
        <span className="fellow-settings-mobile-row-end" aria-hidden="true">
          <Icon name="chevron-right" size={16} />
        </span>
      </>
    );

    if (item.disabled) {
      return (
        <span key={key} className="fellow-settings-mobile-row" aria-disabled="true">
          {inner}
        </span>
      );
    }

    return (
      <Link
        key={key}
        to={item.to}
        search={item.search as never}
        className="fellow-settings-mobile-row active:bg-surface-raised transition-colors"
      >
        {inner}
      </Link>
    );
  };

  return (
    <div className="fellow-mobile-menu-page min-h-dvh bg-surface-lowered flex flex-col relative">
      <header className="fellow-mobile-bar" data-surface="lowered">
        <div className="fellow-mobile-bar-left">
          <h1 className="text-[20px] leading-[26px] tracking-[-0.025em] font-bold text-normal pl-1">
            설정
          </h1>
        </div>
        <div className="fellow-mobile-bar-right">
          <button
            type="button"
            aria-label="설정 닫기"
            onClick={handleClose}
            className="fellow-liquid-glass-btn shrink-0"
          >
            <Icon name="close" size={17} />
          </button>
        </div>
      </header>

      <div className="flex-1 pt-[68px] px-4 pb-10 flex flex-col gap-5">
        <div className="px-1.5 flex items-center gap-3">
          <div className="w-10 h-10 rounded-[10px] bg-surface border border-surface flex items-center justify-center shrink-0">
            {branding.hasCustomLogo ? (
              <img src={branding.logoUrl} alt="" className="w-5 h-5 object-contain" />
            ) : (
              <FellowBrandMark size={20} className="text-normal" />
            )}
          </div>
          <div className="flex flex-col min-w-0">
            <span className="text-[15px] leading-5 font-semibold tracking-[-0.02em] text-normal truncate">
              {branding.name}
            </span>
            <span className="text-[12px] leading-4 text-quiet truncate">
              워크스페이스 관리자 설정
            </span>
          </div>
        </div>

        {visibleGroups.map((group) => (
          <section
            key={group.label}
            aria-label={`${group.label} 설정`}
            className="fellow-settings-mobile-group"
          >
            <h2 className="fellow-settings-mobile-group-label">{group.label}</h2>
            <div className="fellow-settings-mobile-card">{group.items.map(renderRow)}</div>
          </section>
        ))}
      </div>
    </div>
  );
}
