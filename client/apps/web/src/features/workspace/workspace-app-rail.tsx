import { Link } from "@tanstack/react-router";
import { resolveHostAssetUrl } from "@/shared/api/host-connection";
import type { AppSummaryView, PublicBrandingView } from "@/shared/api/types";
import { Icon } from "@/shared/ui/icon";

const APP_TILE_PALETTE = [
  "#2563EB",
  "#16A34A",
  "#EA580C",
  "#0D9488",
  "#7C5CE7",
  "#D97706",
  "#E11D48",
];

export function resolveAppTileColor(slug: string): string {
  let hash = 0;
  for (let i = 0; i < slug.length; i += 1) {
    hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  }
  return APP_TILE_PALETTE[hash % APP_TILE_PALETTE.length]!;
}

export function DefaultWorkspaceMark({ size = 22 }: { size?: number }) {
  return (
    <svg viewBox="0 0 28 28" width={size} height={size} fill="none" aria-hidden="true">
      <rect x="3" y="3" width="10" height="10" rx="3.2" fill="currentColor" />
      <rect x="15" y="3" width="10" height="10" rx="5" fill="currentColor" opacity="0.68" />
      <rect x="3" y="15" width="10" height="10" rx="5" fill="currentColor" opacity="0.68" />
      <rect x="15" y="15" width="10" height="10" rx="3.2" fill="currentColor" />
    </svg>
  );
}

interface WorkspaceAppRailProps {
  branding: PublicBrandingView;
  apps: readonly AppSummaryView[];
  activeAppSlug: string | null;
  isExploreActive: boolean;
  className?: string;
}

/**
 * 좌측 최상위 제품 전환 56px 레일 (워크스페이스 ↔ 독립 연결 외부 제품 전용).
 * Cowork 내부 메뉴는 올리지 않습니다.
 */
export function WorkspaceAppRail({
  branding,
  apps,
  activeAppSlug,
  isExploreActive,
  className = "cowork-ws-app-rail",
}: WorkspaceAppRailProps) {
  const workspaceActive = !activeAppSlug && !isExploreActive;
  const visibleApps = apps.filter((a) => a.approvalStatus !== "pending_install");

  return (
    <div className={className} aria-label="연결 제품 전환 레일">
      <Link
        to="/messages"
        className="cowork-rail-app bg-brand text-brand-on-loud"
        data-active={workspaceActive ? "true" : "false"}
        title={`${branding.name} 워크스페이스`}
        aria-label={`${branding.name} 워크스페이스`}
        aria-current={workspaceActive ? "page" : undefined}
      >
        {workspaceActive ? <span className="cowork-rail-pill" aria-hidden="true" /> : null}
        {branding.hasCustomLogo ? (
          <img
            src={resolveHostAssetUrl(branding.logoUrl)}
            alt=""
            className="w-6 h-6 rounded-[6px] object-contain"
          />
        ) : (
          <DefaultWorkspaceMark size={22} />
        )}
      </Link>

      <div className="w-6 h-px bg-[var(--hkui-sys-color-surface-border)] my-1 shrink-0" role="separator" />

      {visibleApps.map((app) => {
        const active = activeAppSlug === app.slug;
        const bgColor = resolveAppTileColor(app.slug);
        return (
          <Link
            key={app.slug}
            to="/apps/$slug"
            params={{ slug: app.slug }}
            className="cowork-rail-app"
            data-active={active ? "true" : "false"}
            style={{ backgroundColor: bgColor }}
            title={
              app.authMode === "oauth" ? `${app.title} (Cowork SSO)` : app.title
            }
            aria-label={app.title}
            aria-current={active ? "page" : undefined}
          >
            {active ? <span className="cowork-rail-pill" aria-hidden="true" /> : null}
            {app.iconUrl ? (
              <img
                src={resolveHostAssetUrl(app.iconUrl)}
                alt=""
                className="w-6 h-6 rounded-[6px] object-contain"
              />
            ) : (
              <span className="text-[14px] font-semibold text-white leading-none select-none">
                {app.title.slice(0, 1).toUpperCase()}
              </span>
            )}
          </Link>
        );
      })}

      {visibleApps.length > 0 ? (
        <div className="w-6 h-px bg-[var(--hkui-sys-color-surface-border)] my-1 shrink-0" role="separator" />
      ) : null}

      <Link
        to="/explore"
        className="cowork-rail-explore"
        title="제품 · 스킬 · MCP 탐색 및 등록"
        aria-label="제품 · 스킬 · MCP 탐색 및 등록"
        aria-current={isExploreActive ? "page" : undefined}
      >
        <Icon name="compass" variant={isExploreActive ? "duotone" : "linear"} size={19} />
      </Link>
    </div>
  );
}
