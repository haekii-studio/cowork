import { useCallback, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Button, Spinner } from "@haekii-studio/ui-react";
import { useFellowTheme } from "@/shared/model/theme-store";
import {
  buildAppIframeAllow,
  buildAppIframeSrc,
  createPreviewConsent,
  safeGetHostname,
  useAppBridge,
} from "@/features/apps";
import {
  OAuthConsentDialog,
  type PendingOAuthConsent,
} from "@/features/apps";
import { resolveAppTileColor } from "@/features/workspace/app-tile-utils";
import { fellowApi, fellowQueryKeys, meQueryOptions } from "@/shared/api/fellow-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { FellowEmptyState } from "@/shared/ui/fellow-empty-state";
import { Icon } from "@/shared/ui/icon";

export const Route = createFileRoute("/_app/apps/$slug")({
  validateSearch: (search: Record<string, unknown>): { path?: string; consent?: string } => ({
    path:
      typeof search.path === "string" && search.path.startsWith("/") ? search.path : undefined,
    consent: String(search.consent ?? "") === "1" ? "1" : undefined,
  }),
  loader: ({ context, params }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: fellowQueryKeys.apps,
        queryFn: () => fellowApi.apps.list(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: fellowQueryKeys.appDetail(params.slug),
        queryFn: () => fellowApi.apps.get(params.slug),
      }),
    ]),
  component: ExternalAppFullbleedPage,
});

/**
 * W-3 · W-3M. 외부 제품 풀블리드 모드 (/apps/$slug).
 * 데스크톱에서는 AppShell이 232px 사이드바를 숨기고 56px 단독 레일 + 100% iframe 영역으로 전환합니다.
 */
function ExternalAppFullbleedPage() {
  const { slug } = Route.useParams();
  const { path: deepLinkPath, consent: routeConsent } = Route.useSearch();
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const { scheme } = useFellowTheme();

  const resolvedMode: "light" | "dark" =
    scheme === "system"
      ? typeof window !== "undefined" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : scheme;

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [pendingConsent, setPendingConsent] = useState<PendingOAuthConsent | null>(null);
  const [previewDismissed, setPreviewDismissed] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);

  const appsQuery = useQuery({
    queryKey: fellowQueryKeys.apps,
    queryFn: () => fellowApi.apps.list(),
    staleTime: 30_000,
  });

  const appDetailQuery = useQuery({
    queryKey: fellowQueryKeys.appDetail(slug),
    queryFn: () => fellowApi.apps.get(slug),
  });

  const app = appDetailQuery.data;
  const allApps = useMemo(
    () => (appsQuery.data ?? []).filter((a) => a.approvalStatus !== "pending_install"),
    [appsQuery.data],
  );
  const iframeSrc = useMemo(
    () => (app ? buildAppIframeSrc(app.launchUrl, deepLinkPath) : null),
    [app, deepLinkPath],
  );
  const allowedOrigins = useMemo(() => app?.allowedOrigins ?? [], [app?.allowedOrigins]);

  const effectiveConsent: PendingOAuthConsent | null = useMemo(() => {
    if (pendingConsent) return pendingConsent;
    if (routeConsent !== "1" || previewDismissed || !app) return null;
    return createPreviewConsent(app);
  }, [pendingConsent, routeConsent, previewDismissed, app]);

  const resolveTargetBySource = useCallback(
    (source: MessageEventSource | null) => {
      if (!app || !iframeRef.current || source !== iframeRef.current.contentWindow) return null;
      return {
        slug: app.slug,
        app,
        allowedOrigins,
        deepLinkPath: deepLinkPath ?? null,
        iframe: iframeRef.current,
      };
    },
    [app, allowedOrigins, deepLinkPath],
  );

  const getIframeBySlug = useCallback(
    (targetSlug: string) => (targetSlug === slug ? iframeRef.current : null),
    [slug],
  );

  const handleConsentSettled = useCallback(() => {
    setPendingConsent(null);
    setPreviewDismissed(true);
  }, []);

  const { consentSubmitting, handleConsentDecision } = useAppBridge({
    resolvedMode,
    user,
    resolveTargetBySource,
    getIframeBySlug,
    activeDeepLink: {
      slug,
      path: deepLinkPath,
      fallbackOrigin: allowedOrigins[0] ?? null,
    },
    effectiveConsent,
    onAuthRequest: setPendingConsent,
    onConsentSettled: handleConsentSettled,
  });

  const tileColor = resolveAppTileColor(slug);

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-surface">
      {/* 데스크톱 36px 상단 제품 바 */}
      <header className="hidden md:flex h-9 px-4 bg-surface-raised border-b border-surface items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="inline-flex items-center justify-center shrink-0 rounded-[5px] w-[18px] h-[18px] text-[10px] font-semibold text-white overflow-hidden"
            style={{ backgroundColor: tileColor }}
            aria-hidden="true"
          >
            {app?.iconUrl ? (
              <img src={app.iconUrl} alt="" className="w-full h-full object-contain" />
            ) : (
              (app?.title ?? slug).slice(0, 1).toUpperCase()
            )}
          </span>
          <span className="text-[12px] font-medium text-normal truncate">
            {app?.title ?? slug}
          </span>
          {app ? (
            <span className="text-[11.5px] text-quiet font-mono truncate">
              {safeGetHostname(app.launchUrl)}
            </span>
          ) : null}
          {app?.authMode === "oauth" ? (
            <span className="px-1.5 py-[1px] rounded-[4px] bg-success-quiet text-success-on-quiet text-[10.5px] font-medium shrink-0">
              Fellow SSO
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-3 text-[11.5px] text-quiet shrink-0">
          <button
            type="button"
            className="hover:text-normal inline-flex items-center gap-1"
            onClick={() => setReloadNonce((n) => n + 1)}
          >
            <Icon name="refresh" size={13} />
            <span>새로고침</span>
          </button>
          {iframeSrc ? (
            <a
              href={iframeSrc}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-normal inline-flex items-center gap-1"
            >
              <span>새 탭에서 열기</span>
            </a>
          ) : null}
        </div>
      </header>

      {/* 모바일 48px 상단 바: 뒤로가기 + 제품 스위처 */}
      <header className="relative flex md:hidden h-12 px-3 bg-surface-raised border-b border-surface items-center justify-between shrink-0 z-20 gap-2">
        <div className="flex items-center gap-1 min-w-0">
          <Link
            to="/plugins"
            aria-label="플러그인 목록으로 돌아가기"
            className="w-8 h-8 rounded-full inline-flex items-center justify-center text-normal hover:bg-surface-hover active:bg-surface-active shrink-0"
          >
            <Icon name="arrow-left" size={18} />
          </Link>
          <button
            type="button"
            className="inline-flex items-center gap-2 px-1.5 py-1 -mx-1 rounded-[7px] text-[13px] font-medium text-normal hover:bg-surface-hover active:bg-surface-active transition-colors cursor-pointer min-w-0"
            aria-expanded={switcherOpen}
            onClick={() => setSwitcherOpen((v) => !v)}
          >
            <span
              className="inline-flex items-center justify-center shrink-0 rounded-[6px] w-[22px] h-[22px] text-[11px] font-semibold text-white overflow-hidden"
              style={{ backgroundColor: tileColor }}
              aria-hidden="true"
            >
              {app?.iconUrl ? (
                <img src={app.iconUrl} alt="" className="w-full h-full object-contain" />
              ) : (
                (app?.title ?? slug).slice(0, 1).toUpperCase()
              )}
            </span>
            <span className="truncate">{app?.title ?? slug}</span>
            <Icon name="chevron-down" size={13} className="text-quiet" />
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {app?.authMode === "oauth" ? (
            <span className="px-1.5 py-[1px] rounded-[4px] bg-success-quiet text-success-on-quiet text-[10.5px] font-medium">
              SSO
            </span>
          ) : null}
          <button
            type="button"
            className="w-7 h-7 rounded-[6px] inline-flex items-center justify-center text-quiet hover:bg-surface-hover hover:text-normal active:bg-surface-active transition-colors cursor-pointer"
            aria-label="새로고침"
            onClick={() => setReloadNonce((n) => n + 1)}
          >
            <Icon name="refresh" size={15} />
          </button>
        </div>

        {switcherOpen ? (
          <div className="absolute left-3 top-11 w-[220px] fellow-menu-popover z-30">
            <Link
              to="/plugins"
              className="fellow-menu-item"
              onClick={() => setSwitcherOpen(false)}
            >
              <Icon name="widget-4" size={15} className="text-quiet" />
              <span>전체 플러그인 보기</span>
            </Link>
            {allApps.length > 0 ? <div className="h-px bg-[var(--hkui-sys-color-surface-border)] my-1 mx-1.5" /> : null}
            {allApps.map((item) => (
              <Link
                key={item.slug}
                to="/apps/$slug"
                params={{ slug: item.slug }}
                className="fellow-menu-item"
                onClick={() => setSwitcherOpen(false)}
              >
                <span
                  className="w-4 h-4 rounded-[4px] inline-flex items-center justify-center text-[9px] text-white font-semibold shrink-0"
                  style={{ backgroundColor: resolveAppTileColor(item.slug) }}
                >
                  {item.title.slice(0, 1).toUpperCase()}
                </span>
                <span className="truncate">{item.title}</span>
              </Link>
            ))}
          </div>
        ) : null}
      </header>

      <div className="flex-1 min-h-0 flex">
        {appDetailQuery.isLoading ? (
          <div className="flex-1 flex items-center justify-center">
            <Spinner label="외부 제품 연결 중" />
          </div>
        ) : appDetailQuery.isError || !app || !iframeSrc ? (
          <div className="flex-1 flex items-center justify-center p-8">
            <FellowEmptyState
              stage
              kind="not-found"
              title="외부 제품을 불러오지 못했어요"
              description="제품이 등록되어 있는지, 접근 권한이 있는지 확인해 주세요."
              actions={
                <Button variant="outlined" render={<Link to="/plugins" />}>
                  플러그인 목록으로 이동
                </Button>
              }
            />
          </div>
        ) : (() => {
          const iframeAllow = buildAppIframeAllow(app.browserPermissions);
          return (
            <iframe
              key={`${iframeSrc}-${reloadNonce}-${iframeAllow ?? ""}`}
              ref={iframeRef}
              src={iframeSrc}
              title={app.title}
              className="w-full h-full border-0 bg-surface"
              sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-downloads"
              allow={iframeAllow}
              referrerPolicy="strict-origin-when-cross-origin"
            />
          );
        })()}
      </div>

      <OAuthConsentDialog
        request={effectiveConsent}
        submitting={consentSubmitting}
        onApprove={() => void handleConsentDecision("approve")}
        onDeny={() => void handleConsentDecision("deny")}
      />
    </div>
  );
}
