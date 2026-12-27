import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Badge, Button, Spinner, TextField, Tooltip, useToast } from "@haekii-studio/ui-react";
import { useCoworkTheme } from "@/shared/model/theme-store";
import {
  buildAppIframeSrc,
  createPreviewConsent,
  safeGetOrigin,
  useAppBridge,
} from "@/features/apps";
import { OAuthConsentDialog, type PendingOAuthConsent } from "@/features/apps";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  AppCapability,
  AppDetailView,
  AppSummaryView,
} from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import {
  patchAppsFavoriteCache,
  restoreAppsCaches,
  snapshotAppsCaches,
} from "@/shared/lib/optimistic-apps";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { usePageChrome } from "@/shared/ui/layout/page-chrome";

const LAUNCHER_TAB_ID = "__launcher__";
const OPEN_TABS_KEY = "cowork:explore:open-tabs:v1";

const CAPABILITY_LABELS: Record<AppCapability, string> = {
  ui: "화면 UI",
  mcp: "MCP",
  a2ui: "A2UI",
};

interface OpenAppTab {
  slug: string;
  deepLinkPath?: string;
  reloadNonce: number;
}

function readStoredTabs(): OpenAppTab[] {
  try {
    const raw = sessionStorage.getItem(OPEN_TABS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is { slug: string; deepLinkPath?: string } =>
        Boolean(
          item && typeof item === "object" && typeof (item as { slug?: unknown }).slug === "string",
        ),
      )
      .map((item) => ({
        slug: item.slug,
        deepLinkPath: item.deepLinkPath,
        reloadNonce: 0,
      }));
  } catch {
    return [];
  }
}

export const Route = createFileRoute("/_app/explore")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { app?: string; path?: string; consent?: string } => ({
    app: typeof search.app === "string" && search.app.trim() ? search.app.trim() : undefined,
    path:
      typeof search.path === "string" && search.path.startsWith("/") ? search.path : undefined,
    consent: String(search.consent ?? "") === "1" ? "1" : undefined,
  }),
  loaderDeps: ({ search }) => ({ app: search.app }),
  loader: async ({ context, deps }) => {
    await Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.apps,
        queryFn: () => coworkApi.apps.list(),
      }),
      deps.app
        ? prefetchQuiet(context.queryClient, {
            queryKey: coworkQueryKeys.appDetail(deps.app),
            queryFn: () => coworkApi.apps.get(deps.app!),
          })
        : Promise.resolve(),
    ]);
  },
  component: AppsWorkspacePage,
});

function AppsWorkspacePage() {
  const { app: routeAppSlug, path: routeDeepLink, consent: routeConsent } = Route.useSearch();
  const { sidebarToggle } = usePageChrome();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const { scheme } = useCoworkTheme();
  const isAdmin = isAdminRole(user.role);

  const resolvedMode: "light" | "dark" =
    scheme === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : scheme;

  const [launcherSearch, setLauncherSearch] = useState("");
  const [openTabs, setOpenTabs] = useState<OpenAppTab[]>(() => {
    const stored = readStoredTabs();
    if (routeAppSlug && !stored.some((t) => t.slug === routeAppSlug)) {
      return [...stored, { slug: routeAppSlug, deepLinkPath: routeDeepLink, reloadNonce: 0 }];
    }
    return stored;
  });
  const [trackedRouteKey, setTrackedRouteKey] = useState<string>(
    `${routeAppSlug ?? ""}|${routeDeepLink ?? ""}`,
  );
  const activeTabId = routeAppSlug ?? LAUNCHER_TAB_ID;
  const [pendingConsent, setPendingConsent] = useState<PendingOAuthConsent | null>(null);
  const [previewDismissed, setPreviewDismissed] = useState(false);

  const iframeMapRef = useRef<Map<string, HTMLIFrameElement>>(new Map());
  const detailCacheRef = useRef<Map<string, AppDetailView>>(new Map());
  const openTabsRef = useRef<OpenAppTab[]>(openTabs);
  const favInFlightRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    openTabsRef.current = openTabs;
  }, [openTabs]);

  // URL search(?app=<slug>)가 사이드바 즐겨찾기 클릭 등으로 변경되면 해당 탭을 즉시 목록에 반영합니다.
  const currentRouteKey = `${routeAppSlug ?? ""}|${routeDeepLink ?? ""}`;
  if (currentRouteKey !== trackedRouteKey) {
    setTrackedRouteKey(currentRouteKey);
    if (routeAppSlug) {
      const exists = openTabs.find((t) => t.slug === routeAppSlug);
      if (!exists) {
        setOpenTabs([...openTabs, { slug: routeAppSlug, deepLinkPath: routeDeepLink, reloadNonce: 0 }]);
      } else if (routeDeepLink && exists.deepLinkPath !== routeDeepLink) {
        setOpenTabs(
          openTabs.map((t) =>
            t.slug === routeAppSlug ? { ...t, deepLinkPath: routeDeepLink } : t,
          ),
        );
      }
    }
  }

  const appsQuery = useQuery({
    queryKey: coworkQueryKeys.apps,
    queryFn: () => coworkApi.apps.list(),
  });

  // 미설치 대기(pending_install) 상태의 앱은 익스텐션에서 관리자 승인 후 런처에 노출합니다.
  const allApps = useMemo(
    () => (appsQuery.data ?? []).filter((a) => a.approvalStatus !== "pending_install"),
    [appsQuery.data],
  );
  const appBySlug = useMemo(() => new Map(allApps.map((a) => [a.slug, a])), [allApps]);

  const favoriteMutation = useMutation({
    mutationFn: async ({ slug, favorited }: { slug: string; favorited: boolean }) => {
      if (favorited) {
        await coworkApi.apps.removeFavorite(slug);
      } else {
        await coworkApi.apps.addFavorite(slug);
      }
      return { slug, nextFavorited: !favorited };
    },
    onMutate: async ({ slug, favorited }) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: coworkQueryKeys.apps }),
        queryClient.cancelQueries({ queryKey: coworkQueryKeys.appFavorites }),
      ]);
      const snapshot = snapshotAppsCaches(queryClient);
      patchAppsFavoriteCache(queryClient, slug, !favorited);
      return { snapshot };
    },
    onSuccess: ({ nextFavorited }) => {
      toast.show({
        title: nextFavorited
          ? "즐겨찾기에 추가했어요. 사이드바에서도 바로 열 수 있어요."
          : "즐겨찾기에서 해제했어요.",
        color: nextFavorited ? "success" : "neutral",
      });
    },
    onError: (err, _vars, context) => {
      if (context) {
        restoreAppsCaches(queryClient, context.snapshot);
      }
      toast.show({
        title:
          err instanceof ProblemDetailsError
            ? err.message
            : "즐겨찾기를 변경하지 못했어요. 잠시 후 다시 시도해 주세요.",
        color: "danger",
      });
    },
    onSettled: (_data, _err, { slug }) => {
      favInFlightRef.current.delete(slug);
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.appFavorites }),
      ]);
    },
  });

  const handleToggleFavorite = (slug: string, favorited: boolean) => {
    if (favInFlightRef.current.has(slug)) return;
    favInFlightRef.current.add(slug);
    favoriteMutation.mutate({ slug, favorited });
  };

  const activeAppSlug = activeTabId !== LAUNCHER_TAB_ID ? activeTabId : null;

  const activeAppDetailQuery = useQuery({
    queryKey: coworkQueryKeys.appDetail(activeAppSlug ?? ""),
    queryFn: () => coworkApi.apps.get(activeAppSlug!),
    enabled: Boolean(activeAppSlug),
  });

  useEffect(() => {
    if (activeAppDetailQuery.data) {
      detailCacheRef.current.set(activeAppDetailQuery.data.slug, activeAppDetailQuery.data);
    }
  }, [activeAppDetailQuery.data]);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        OPEN_TABS_KEY,
        JSON.stringify(openTabs.map((t) => ({ slug: t.slug, deepLinkPath: t.deepLinkPath }))),
      );
    } catch {
      // sessionStorage 비가용 환경 무시
    }
  }, [openTabs]);

  const openOrFocusApp = useCallback(
    (slug: string, deepLinkPath?: string) => {
      setOpenTabs((prev) => {
        const exists = prev.find((t) => t.slug === slug);
        if (exists) {
          if (deepLinkPath && exists.deepLinkPath !== deepLinkPath) {
            return prev.map((t) => (t.slug === slug ? { ...t, deepLinkPath } : t));
          }
          return prev;
        }
        return [...prev, { slug, deepLinkPath, reloadNonce: 0 }];
      });
      void navigate({
        to: "/explore",
        search: { app: slug, path: deepLinkPath },
        replace: true,
      });
    },
    [navigate],
  );

  const resolveTargetBySource = useCallback(
    (source: MessageEventSource | null) => {
      let matchedSlug: string | null = null;
      let matchedFrame: HTMLIFrameElement | null = null;
      for (const [slug, frame] of iframeMapRef.current.entries()) {
        if (frame.contentWindow === source) {
          matchedSlug = slug;
          matchedFrame = frame;
          break;
        }
      }
      if (!matchedSlug || !matchedFrame) return null;

      const appSummary = appBySlug.get(matchedSlug);
      const appDetail = detailCacheRef.current.get(matchedSlug);
      const fallbackOrigin = appSummary ? safeGetOrigin(appSummary.launchUrl) : null;
      const allowedOrigins = appDetail?.allowedOrigins ?? (fallbackOrigin ? [fallbackOrigin] : []);
      const tab = openTabsRef.current.find((t) => t.slug === matchedSlug);

      return {
        slug: matchedSlug,
        app: appDetail,
        allowedOrigins,
        deepLinkPath: tab?.deepLinkPath ?? null,
        iframe: matchedFrame,
      };
    },
    [appBySlug],
  );

  const getIframeBySlug = useCallback(
    (slug: string) => iframeMapRef.current.get(slug) ?? null,
    [],
  );

  const effectiveConsent: PendingOAuthConsent | null = useMemo(() => {
    if (pendingConsent) return pendingConsent;
    const detail = activeAppDetailQuery.data;
    if (routeConsent !== "1" || previewDismissed || !detail) return null;
    return createPreviewConsent(detail);
  }, [pendingConsent, routeConsent, previewDismissed, activeAppDetailQuery.data]);

  const handleConsentSettled = useCallback(() => {
    setPendingConsent(null);
    setPreviewDismissed(true);
  }, []);

  const { consentSubmitting, handleConsentDecision, disconnectSlug } = useAppBridge({
    resolvedMode,
    user,
    resolveTargetBySource,
    getIframeBySlug,
    effectiveConsent,
    onAuthRequest: setPendingConsent,
    onConsentSettled: handleConsentSettled,
  });

  const closeTab = useCallback(
    (slug: string) => {
      setOpenTabs((prev) => {
        const next = prev.filter((t) => t.slug !== slug);
        if (activeTabId === slug) {
          const fallback = next[next.length - 1]?.slug ?? LAUNCHER_TAB_ID;
          void navigate({
            to: "/explore",
            search: fallback === LAUNCHER_TAB_ID ? {} : { app: fallback },
            replace: true,
          });
        }
        return next;
      });
      iframeMapRef.current.delete(slug);
      disconnectSlug(slug);
    },
    [activeTabId, disconnectSlug, navigate],
  );

  const reloadActiveTab = () => {
    if (!activeAppSlug) return;
    setOpenTabs((prev) =>
      prev.map((t) => (t.slug === activeAppSlug ? { ...t, reloadNonce: t.reloadNonce + 1 } : t)),
    );
  };

  const filteredLauncherApps = useMemo(() => {
    const q = launcherSearch.trim().toLowerCase();
    if (!q) return allApps;
    return allApps.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.slug.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        a.tags.some((t) => t.toLowerCase().includes(q)),
    );
  }, [allApps, launcherSearch]);

  const favoriteLauncherApps = useMemo(
    () =>
      filteredLauncherApps
        .filter((a) => a.favorited)
        .sort((a, b) => (a.favoritePosition ?? 999) - (b.favoritePosition ?? 999)),
    [filteredLauncherApps],
  );

  const nonFavoriteLauncherApps = useMemo(
    () => filteredLauncherApps.filter((a) => !a.favorited),
    [filteredLauncherApps],
  );

  const activeSummary: AppSummaryView | undefined = activeAppSlug
    ? appBySlug.get(activeAppSlug)
    : undefined;
  const activeTabObj = openTabs.find((t) => t.slug === activeAppSlug);

  const renderAppCard = (app: AppSummaryView) => {
    const isOpen = openTabs.some((t) => t.slug === app.slug);
    const caps = app.capabilities && app.capabilities.length > 0 ? app.capabilities : (["ui"] as AppCapability[]);
    return (
      <div
        key={app.id}
        role="button"
        tabIndex={0}
        className="cowork-explore-app-card"
        data-open={isOpen ? "" : undefined}
        onClick={() => openOrFocusApp(app.slug)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openOrFocusApp(app.slug);
          }
        }}
      >
        <div className="cowork-explore-app-card-top">
          <span className="cowork-explore-app-icon" aria-hidden="true">
            {app.iconUrl ? (
              <img src={app.iconUrl} alt="" />
            ) : (
              <Icon name="grid" variant="duotone" size={22} />
            )}
          </span>
          <div className="cowork-row" style={{ gap: "4px", alignItems: "center" }}>
            {isOpen ? (
              <Badge color="success" variant="filled" size="xs">
                열림
              </Badge>
            ) : null}
            {app.sourceDisconnected ? (
              <Badge color="warning" variant="filled" size="xs">
                원본 끊김
              </Badge>
            ) : null}
            <Tooltip content={app.favorited ? "즐겨찾기 해제" : "사이드바 즐겨찾기에 고정"}>
              <button
                type="button"
                className="cowork-app-fav-btn"
                data-favorited={app.favorited ? "" : undefined}
                aria-label={app.favorited ? `${app.title} 즐겨찾기 해제` : `${app.title} 즐겨찾기 추가`}
                aria-pressed={Boolean(app.favorited)}
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleFavorite(app.slug, Boolean(app.favorited));
                }}
              >
                <Icon name="star" variant={app.favorited ? "solid" : "linear"} size={16} />
              </button>
            </Tooltip>
          </div>
        </div>
        <div className="cowork-explore-app-card-body">
          <strong className="cowork-explore-app-title">{app.title}</strong>
          <p className="cowork-explore-app-desc">{app.description}</p>
        </div>
        <div className="cowork-explore-app-card-foot">
          <div className="cowork-cap-badges">
            {caps.map((cap) => (
              <Badge key={cap} color={cap === "mcp" ? "brand" : "neutral"} variant="outlined" size="xs">
                {CAPABILITY_LABELS[cap]}
              </Badge>
            ))}
          </div>
          <span className="cowork-explore-app-open-label">
            {isOpen ? "탭으로 이동" : "열기"}
            <Icon name="arrow-right" size={12} />
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="cowork-explore-workspace">
      <h1 className="cowork-sr-only">앱 — 설치된 사내 인앱 및 즐겨찾기 멀티탭 워크스페이스</h1>

      <header className="cowork-explore-topbar">
        <span className="cowork-desktop-only cowork-explore-sidebar-slot">{sidebarToggle}</span>
        {activeAppSlug ? (
          <button
            type="button"
            className="md:hidden w-8 h-8 rounded-full inline-flex items-center justify-center text-normal hover:bg-surface-hover active:bg-surface-active shrink-0"
            aria-label="앱 목록으로 돌아가기"
            onClick={() => {
              void navigate({ to: "/explore", search: {}, replace: true });
            }}
          >
            <Icon name="arrow-left" size={18} />
          </button>
        ) : null}

        <div className="cowork-explore-tabstrip" role="tablist" aria-label="열린 인앱 탭">
          <button
            type="button"
            role="tab"
            aria-selected={activeTabId === LAUNCHER_TAB_ID}
            className="cowork-explore-tab"
            data-active={activeTabId === LAUNCHER_TAB_ID ? "" : undefined}
            onClick={() => {
              void navigate({ to: "/explore", search: {}, replace: true });
            }}
          >
            <Icon
              name="grid"
              variant={activeTabId === LAUNCHER_TAB_ID ? "duotone" : "linear"}
              size={15}
            />
            <span>전체 앱</span>
          </button>

          {openTabs.map((tab) => {
            const meta = appBySlug.get(tab.slug);
            const active = activeTabId === tab.slug;
            return (
              <div
                key={tab.slug}
                className="cowork-explore-tab-pill"
                data-active={active ? "" : undefined}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className="cowork-explore-tab-select"
                  onClick={() => openOrFocusApp(tab.slug, tab.deepLinkPath)}
                >
                  <Icon name="grid" variant={active ? "duotone" : "linear"} size={14} />
                  <span className="cowork-explore-tab-title">{meta?.title ?? tab.slug}</span>
                </button>
                <button
                  type="button"
                  className="cowork-explore-tab-close"
                  aria-label={`${meta?.title ?? tab.slug} 탭 닫기`}
                  onClick={() => closeTab(tab.slug)}
                >
                  <Icon name="close" size={12} />
                </button>
              </div>
            );
          })}
        </div>

        <div className="cowork-explore-topbar-actions">
          {activeSummary ? (
            <>
              <Tooltip content={activeSummary.favorited ? "즐겨찾기 해제" : "즐겨찾기에 추가"}>
                <button
                  type="button"
                  className="cowork-app-fav-btn"
                  data-favorited={activeSummary.favorited ? "" : undefined}
                  aria-label={activeSummary.favorited ? "즐겨찾기 해제" : "즐겨찾기 추가"}
                  onClick={() =>
                    handleToggleFavorite(activeSummary.slug, Boolean(activeSummary.favorited))
                  }
                >
                  <Icon name="star" variant={activeSummary.favorited ? "solid" : "linear"} size={16} />
                </button>
              </Tooltip>
              <Badge
                color={activeSummary.authMode === "oauth" ? "brand" : "neutral"}
                variant="filled"
                size="xs"
                className="cowork-desktop-only"
              >
                {activeSummary.authMode === "oauth" ? "SSO" : "무인증"}
              </Badge>
              {isAdmin && activeSummary.adminUrl ? (
                <Button
                  variant="plain"
                  size="xs"
                  className="cowork-desktop-only"
                  start={<Icon name="settings" size={14} />}
                  render={<Link to="/admin/apps/$slug" params={{ slug: activeSummary.slug }} />}
                >
                  앱 관리
                </Button>
              ) : null}
              <Tooltip content="현재 탭 새로고침">
                <Button
                  variant="plain"
                  size="s"
                  className="cowork-header-icon-btn"
                  aria-label="현재 탭 새로고침"
                  onClick={reloadActiveTab}
                >
                  <Icon name="refresh" size={16} />
                </Button>
              </Tooltip>
              <Tooltip content="새 창으로 열기">
                <Button
                  variant="plain"
                  size="s"
                  className="cowork-header-icon-btn cowork-desktop-only"
                  aria-label="새 창으로 열기"
                  render={
                    <a
                      href={buildAppIframeSrc(activeSummary.launchUrl, activeTabObj?.deepLinkPath)}
                      target="_blank"
                      rel="noopener noreferrer"
                    />
                  }
                >
                  <Icon name="external-link" size={16} />
                </Button>
              </Tooltip>
            </>
          ) : (
            <Button
              variant="plain"
              size="xs"
              className="cowork-desktop-only"
              start={<Icon name="shapes" size={14} />}
              render={<Link to="/catalog" search={{ tab: "apps" }} />}
            >
              익스텐션에서 앱 찾기
            </Button>
          )}
        </div>
      </header>

      <div className="cowork-explore-stage">
        <section
          className="cowork-explore-launcher"
          hidden={activeTabId !== LAUNCHER_TAB_ID}
          aria-label="설치된 인앱 런처"
        >
          <div className="cowork-explore-launcher-inner">
            <div className="cowork-explore-launcher-head">
              <div className="cowork-stack-2xs">
                <h2 className="cowork-explore-launcher-title">앱</h2>
                <p
                  className="cowork-muted"
                  style={{ margin: 0, fontSize: "var(--hkui-sys-font-size-s)" }}
                >
                  별표를 눌러 즐겨찾기하면 데스크탑 사이드바와 모바일 상단에서 1클릭으로 열 수
                  있습니다.
                </p>
              </div>
              <div className="cowork-explore-launcher-search">
                <TextField
                  variant="filled"
                  aria-label="설치된 앱 검색"
                  placeholder="앱 이름 또는 태그 검색..."
                  start={<Icon name="search" size={14} />}
                  value={launcherSearch}
                  onChange={(e) => setLauncherSearch(e.target.value)}
                />
              </div>
            </div>

            {appsQuery.isLoading ? (
              <div className="cowork-app-host-state">
                <Spinner label="설치된 인앱 불러오는 중" />
              </div>
            ) : filteredLauncherApps.length === 0 ? (
              <CoworkEmptyState
                stage
                kind={launcherSearch.trim() ? "search" : "empty"}
                title={
                  launcherSearch.trim()
                    ? "검색어와 일치하는 앱이 없습니다"
                    : "아직 설치된 사내 앱이 없습니다"
                }
                description="Git 저장소에 cowork-app.json을 추가하거나 익스텐션에서 승인된 업무 앱을 설치해 보세요."
                actions={
                  <Button
                    color="brand"
                    variant="accent"
                    size="s"
                    start={<Icon name="shapes" size={14} />}
                    render={<Link to="/catalog" search={{ tab: "apps" }} />}
                  >
                    익스텐션 앱 보기
                  </Button>
                }
              />
            ) : (
              <>
                {favoriteLauncherApps.length > 0 ? (
                  <div className="cowork-app-section">
                    <div className="cowork-app-section-head">
                      <h3 className="cowork-app-section-title">
                        <Icon name="star" variant="solid" size={14} />
                        <span>즐겨찾기 ({favoriteLauncherApps.length})</span>
                      </h3>
                    </div>
                    <div className="cowork-explore-app-grid">
                      {favoriteLauncherApps.map((app) => renderAppCard(app))}
                    </div>
                  </div>
                ) : null}

                <div className="cowork-app-section">
                  {favoriteLauncherApps.length > 0 ? (
                    <div className="cowork-app-section-head">
                      <h3 className="cowork-app-section-title">
                        <span>
                          {nonFavoriteLauncherApps.length > 0
                            ? `전체 앱 (${nonFavoriteLauncherApps.length})`
                            : "모든 앱이 즐겨찾기에 등록되어 있습니다"}
                        </span>
                      </h3>
                    </div>
                  ) : null}
                  {nonFavoriteLauncherApps.length > 0 ? (
                    <div className="cowork-explore-app-grid">
                      {nonFavoriteLauncherApps.map((app) => renderAppCard(app))}
                    </div>
                  ) : null}
                </div>
              </>
            )}
          </div>
        </section>

        {openTabs.map((tab) => {
          const meta = appBySlug.get(tab.slug);
          const active = activeTabId === tab.slug;
          const src = meta ? buildAppIframeSrc(meta.launchUrl, tab.deepLinkPath) : null;
          return (
            <div key={tab.slug} className="cowork-explore-tab-panel" hidden={!active}>
              {src ? (
                <iframe
                  key={`${src}-${tab.reloadNonce}`}
                  ref={(el) => {
                    if (el) iframeMapRef.current.set(tab.slug, el);
                    else iframeMapRef.current.delete(tab.slug);
                  }}
                  src={src}
                  title={meta?.title ?? tab.slug}
                  className="cowork-app-host-iframe"
                  sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-downloads"
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              ) : (
                <div className="cowork-app-host-state">
                  <Spinner label="인앱 연결 중" />
                </div>
              )}
            </div>
          );
        })}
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
