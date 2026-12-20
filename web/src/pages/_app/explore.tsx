import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Badge, Button, Spinner, TextField, Tooltip, useToast } from "@haekii-studio/ui-react";
import { useDenTheme } from "@/app/providers/theme-store";
import { OAuthConsentDialog, type PendingOAuthConsent } from "@/features/apps/oauth-consent-dialog";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { ProblemDetailsError } from "@/shared/api/http";
import type { AppDetailView, AppSummaryView, OAuthScope } from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import { DenEmptyState } from "@/shared/ui/den-empty-state";
import { Icon } from "@/shared/ui/icon";
import { usePageChrome } from "@/shared/ui/layout/page-chrome";

const LAUNCHER_TAB_ID = "__launcher__";
const OPEN_TABS_KEY = "den:explore:open-tabs:v1";

const VALID_SCOPES = new Set<string>([
  "identity:read",
  "notifications:write",
  "files:read",
  "files:write",
  "ontology:read",
]);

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
        Boolean(item && typeof item === "object" && typeof (item as { slug?: unknown }).slug === "string"),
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

function buildIframeSrc(baseUrl: string, deepLinkPath?: string): string {
  if (!deepLinkPath || !deepLinkPath.startsWith("/") || deepLinkPath.startsWith("//")) {
    return baseUrl;
  }
  try {
    const parsed = new URL(baseUrl);
    return new URL(deepLinkPath, parsed.origin).toString();
  } catch {
    return baseUrl;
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
        queryKey: denQueryKeys.apps,
        queryFn: () => denApi.apps.list(),
      }),
      deps.app
        ? prefetchQuiet(context.queryClient, {
            queryKey: denQueryKeys.appDetail(deps.app),
            queryFn: () => denApi.apps.get(deps.app!),
          })
        : Promise.resolve(),
    ]);
  },
  component: ExploreWorkspacePage,
});

function ExploreWorkspacePage() {
  const { app: routeAppSlug, path: routeDeepLink, consent: routeConsent } = Route.useSearch();
  const { sidebarToggle, unreadNotificationCount } = usePageChrome();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const { scheme } = useDenTheme();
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
  const [activeTabId, setActiveTabId] = useState<string>(() => routeAppSlug ?? LAUNCHER_TAB_ID);
  const [pendingConsent, setPendingConsent] = useState<PendingOAuthConsent | null>(null);
  const [previewDismissed, setPreviewDismissed] = useState(false);
  const [consentSubmitting, setConsentSubmitting] = useState(false);

  const iframeMapRef = useRef<Map<string, HTMLIFrameElement>>(new Map());
  const detailCacheRef = useRef<Map<string, AppDetailView>>(new Map());

  const appsQuery = useQuery({
    queryKey: denQueryKeys.apps,
    queryFn: () => denApi.apps.list(),
  });

  const allApps = useMemo(() => appsQuery.data ?? [], [appsQuery.data]);
  const appBySlug = useMemo(() => new Map(allApps.map((a) => [a.slug, a])), [allApps]);

  const activeAppSlug = activeTabId !== LAUNCHER_TAB_ID ? activeTabId : null;

  const activeAppDetailQuery = useQuery({
    queryKey: denQueryKeys.appDetail(activeAppSlug ?? ""),
    queryFn: () => denApi.apps.get(activeAppSlug!),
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
      setActiveTabId(slug);
      void navigate({
        to: "/explore",
        search: { app: slug, path: deepLinkPath },
        replace: true,
      });
    },
    [navigate],
  );

  const closeTab = useCallback(
    (slug: string) => {
      setOpenTabs((prev) => {
        const next = prev.filter((t) => t.slug !== slug);
        if (activeTabId === slug) {
          const fallback = next[next.length - 1]?.slug ?? LAUNCHER_TAB_ID;
          setActiveTabId(fallback);
          void navigate({
            to: "/explore",
            search: fallback === LAUNCHER_TAB_ID ? {} : { app: fallback },
            replace: true,
          });
        }
        return next;
      });
      iframeMapRef.current.delete(slug);
    },
    [activeTabId, navigate],
  );

  const reloadActiveTab = () => {
    if (!activeAppSlug) return;
    setOpenTabs((prev) =>
      prev.map((t) => (t.slug === activeAppSlug ? { ...t, reloadNonce: t.reloadNonce + 1 } : t)),
    );
  };

  // 전역 postMessage 호스트 브리지 (열린 모든 탭 지원)
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      let matchedSlug: string | null = null;
      for (const [slug, frame] of iframeMapRef.current.entries()) {
        if (frame.contentWindow === event.source) {
          matchedSlug = slug;
          break;
        }
      }
      if (!matchedSlug) return;

      const appSummary = appBySlug.get(matchedSlug);
      const appDetail = detailCacheRef.current.get(matchedSlug);
      const allowedOrigins =
        appDetail?.allowedOrigins ?? (appSummary ? [new URL(appSummary.launchUrl).origin] : []);
      if (!allowedOrigins.includes(event.origin)) return;

      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data !== "object" || typeof data.type !== "string") return;

      const frameWin = iframeMapRef.current.get(matchedSlug)?.contentWindow;
      if (!frameWin) return;

      if (data.type === "den:app:ready") {
        const tab = openTabs.find((t) => t.slug === matchedSlug);
        frameWin.postMessage(
          {
            type: "den:host:init",
            payload: {
              denOrigin: window.location.origin,
              appSlug: matchedSlug,
              mode: resolvedMode,
              deepLinkPath: tab?.deepLinkPath ?? null,
              user: { id: user.id, displayName: user.displayName, role: user.role },
            },
          },
          event.origin,
        );
        return;
      }

      if (data.type === "den:app:toast" && typeof data.title === "string") {
        const color =
          data.color === "success" || data.color === "warning" || data.color === "danger"
            ? data.color
            : "neutral";
        toast.show({ title: data.title, color });
        return;
      }

      if (data.type === "den:app:auth-request") {
        const detail = appDetail;
        if (!detail || detail.authMode !== "oauth" || !detail.oauthClientId) {
          frameWin.postMessage(
            {
              type: "den:host:auth-response",
              state: typeof data.state === "string" ? data.state : undefined,
              error: "이 앱은 OAuth 인증을 사용하지 않습니다.",
            },
            event.origin,
          );
          return;
        }
        const rawClientId =
          typeof data.clientId === "string" ? data.clientId : detail.oauthClientId;
        const rawScopes = Array.isArray(data.scopes)
          ? data.scopes.filter((s): s is OAuthScope => typeof s === "string" && VALID_SCOPES.has(s))
          : detail.requestedScopes;
        const codeChallenge = typeof data.codeChallenge === "string" ? data.codeChallenge : "";
        if (!codeChallenge) return;

        setPendingConsent({
          appSlug: detail.slug,
          appTitle: detail.title,
          appIconUrl: detail.iconUrl,
          origin: event.origin,
          clientId: rawClientId,
          scopes: rawScopes.length > 0 ? rawScopes : ["identity:read"],
          codeChallenge,
          redirectUri: typeof data.redirectUri === "string" ? data.redirectUri : undefined,
          state: typeof data.state === "string" ? data.state : undefined,
        });
      }
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [appBySlug, openTabs, resolvedMode, toast, user.displayName, user.id, user.role]);

  const effectiveConsent: PendingOAuthConsent | null = useMemo(() => {
    if (pendingConsent) return pendingConsent;
    const detail = activeAppDetailQuery.data;
    if (
      routeConsent !== "1" ||
      previewDismissed ||
      !detail ||
      detail.authMode !== "oauth" ||
      !detail.oauthClientId
    ) {
      return null;
    }
    return {
      appSlug: detail.slug,
      appTitle: detail.title,
      appIconUrl: detail.iconUrl,
      origin: detail.allowedOrigins[0] ?? new URL(detail.launchUrl).origin,
      clientId: detail.oauthClientId,
      scopes: detail.requestedScopes.length > 0 ? detail.requestedScopes : ["identity:read"],
      codeChallenge: "preview_pkce_challenge_43_chars_minimum_length_ok",
      state: "preview",
    };
  }, [pendingConsent, routeConsent, previewDismissed, activeAppDetailQuery.data]);

  const handleConsentDecision = async (decision: "approve" | "deny") => {
    if (!effectiveConsent) return;
    const targetWin = iframeMapRef.current.get(effectiveConsent.appSlug)?.contentWindow;
    if (decision === "deny") {
      targetWin?.postMessage(
        { type: "den:host:auth-response", error: "access_denied", state: effectiveConsent.state },
        effectiveConsent.origin,
      );
      setPendingConsent(null);
      setPreviewDismissed(true);
      return;
    }

    setConsentSubmitting(true);
    try {
      const res = await denApi.oauth.authorizeDecide({
        clientId: effectiveConsent.clientId,
        scopes: effectiveConsent.scopes,
        codeChallenge: effectiveConsent.codeChallenge,
        codeChallengeMethod: "S256",
        redirectUri: effectiveConsent.redirectUri,
        approve: true,
      });
      if (res.status === "authorized" && res.code) {
        targetWin?.postMessage(
          { type: "den:host:auth-response", code: res.code, state: effectiveConsent.state },
          effectiveConsent.origin,
        );
        void queryClient.invalidateQueries({ queryKey: denQueryKeys.oauthGrants });
        toast.show({
          title: `${effectiveConsent.appTitle} 계정 연결을 승인했습니다.`,
          color: "success",
        });
      }
      setPendingConsent(null);
      setPreviewDismissed(true);
    } catch (err) {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "승인 처리에 실패했습니다.",
        color: "danger",
      });
    } finally {
      setConsentSubmitting(false);
    }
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

  const activeSummary: AppSummaryView | undefined = activeAppSlug
    ? appBySlug.get(activeAppSlug)
    : undefined;
  const activeTabObj = openTabs.find((t) => t.slug === activeAppSlug);

  return (
    <div className="den-explore-workspace">
      <h1 className="den-sr-only">탐색 — 설치된 업무 인앱 멀티탭 워크스페이스</h1>

      {/* 최상단 1줄 통합 브라우저 탭 스트립 (데스크탑 풀블리드 · 모바일 가로 스크롤 풀폭) */}
      <header className="den-explore-topbar">
        <span className="den-desktop-only den-explore-sidebar-slot">{sidebarToggle}</span>

        <div className="den-explore-tabstrip" role="tablist" aria-label="열린 인앱 탭">
          <button
            type="button"
            role="tab"
            aria-selected={activeTabId === LAUNCHER_TAB_ID}
            className="den-explore-tab"
            data-active={activeTabId === LAUNCHER_TAB_ID ? "" : undefined}
            onClick={() => {
              setActiveTabId(LAUNCHER_TAB_ID);
              void navigate({ to: "/explore", search: {}, replace: true });
            }}
          >
            <Icon
              name="compass"
              variant={activeTabId === LAUNCHER_TAB_ID ? "duotone" : "linear"}
              size={15}
            />
            <span>앱 런처</span>
          </button>

          {openTabs.map((tab) => {
            const meta = appBySlug.get(tab.slug);
            const active = activeTabId === tab.slug;
            return (
              <div
                key={tab.slug}
                className="den-explore-tab-pill"
                data-active={active ? "" : undefined}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className="den-explore-tab-select"
                  onClick={() => openOrFocusApp(tab.slug, tab.deepLinkPath)}
                >
                  <Icon name="grid" variant={active ? "duotone" : "linear"} size={14} />
                  <span className="den-explore-tab-title">{meta?.title ?? tab.slug}</span>
                </button>
                <button
                  type="button"
                  className="den-explore-tab-close"
                  aria-label={`${meta?.title ?? tab.slug} 탭 닫기`}
                  onClick={() => closeTab(tab.slug)}
                >
                  <Icon name="close" size={12} />
                </button>
              </div>
            );
          })}
        </div>

        <div className="den-explore-topbar-actions">
          {activeSummary ? (
            <>
              <Badge
                color={activeSummary.authMode === "oauth" ? "brand" : "neutral"}
                variant="filled"
                size="xs"
                className="den-desktop-only"
              >
                {activeSummary.authMode === "oauth" ? "OAuth 2.0" : "무인증"}
              </Badge>
              {isAdmin && activeSummary.adminUrl ? (
                <Button
                  variant="plain"
                  size="xs"
                  className="den-desktop-only"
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
                  className="den-header-icon-btn"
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
                  className="den-header-icon-btn den-desktop-only"
                  aria-label="새 창으로 열기"
                  render={
                    <a
                      href={buildIframeSrc(activeSummary.launchUrl, activeTabObj?.deepLinkPath)}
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
            <>
              <Button
                variant="plain"
                size="xs"
                className="den-desktop-only"
                start={<Icon name="shapes" size={14} />}
                render={<Link to="/catalog" search={{ category: "apps" }} />}
              >
                마켓에서 더 찾기
              </Button>
              <Button
                variant="plain"
                size="s"
                className="den-header-icon-btn den-mobile-only den-notif-header-btn"
                aria-label={
                  unreadNotificationCount > 0
                    ? `알림함 열기 (안 읽음 ${unreadNotificationCount}건)`
                    : "알림함 열기"
                }
                render={<Link to="/notifications" />}
              >
                <Icon
                  name="bell"
                  variant={unreadNotificationCount > 0 ? "duotone" : "linear"}
                  size={18}
                />
                {unreadNotificationCount > 0 ? (
                  <span className="den-notif-badge-dot" aria-hidden="true">
                    {unreadNotificationCount > 9 ? "9+" : unreadNotificationCount}
                  </span>
                ) : null}
              </Button>
            </>
          )}
        </div>
      </header>

      {/* 풀블리드 스테이지: 앱 런처 + 숨김 유지 멀티탭 iframe */}
      <div className="den-explore-stage">
        <section
          className="den-explore-launcher"
          hidden={activeTabId !== LAUNCHER_TAB_ID}
          aria-label="설치된 인앱 런처"
        >
          <div className="den-explore-launcher-inner">
            <div className="den-explore-launcher-head">
              <div className="den-stack-2xs">
                <h2 className="den-explore-launcher-title">설치된 업무 인앱</h2>
                <p
                  className="den-muted"
                  style={{ margin: 0, fontSize: "var(--hkui-sys-font-size-s)" }}
                >
                  앱을 클릭하면 상단 탭으로 열립니다. 여러 앱을 띄워 두고 작업 상태를 유지한 채
                  전환할 수 있습니다.
                </p>
              </div>
              <div className="den-explore-launcher-search">
                <TextField
                  variant="filled"
                  size="s"
                  aria-label="설치된 앱 검색"
                  placeholder="앱 이름 또는 태그 검색..."
                  start={<Icon name="search" size={14} />}
                  value={launcherSearch}
                  onChange={(e) => setLauncherSearch(e.target.value)}
                />
              </div>
            </div>

            {appsQuery.isLoading ? (
              <div className="den-app-host-state">
                <Spinner label="설치된 인앱 불러오는 중" />
              </div>
            ) : filteredLauncherApps.length === 0 ? (
              <DenEmptyState
                stage
                kind={launcherSearch.trim() ? "search" : "empty"}
                title={
                  launcherSearch.trim()
                    ? "검색어와 일치하는 인앱이 없습니다"
                    : "아직 설치된 인앱이 없습니다"
                }
                description="마켓스토어에서 팀에 필요한 인앱을 등록하거나 설치해 바로 사용해 보세요."
                actions={
                  <Button
                    color="brand"
                    variant="accent"
                    size="s"
                    start={<Icon name="shapes" size={14} />}
                    render={<Link to="/catalog" search={{ category: "apps" }} />}
                  >
                    마켓스토어 인앱 보기
                  </Button>
                }
              />
            ) : (
              <div className="den-explore-app-grid">
                {filteredLauncherApps.map((app) => {
                  const isOpen = openTabs.some((t) => t.slug === app.slug);
                  return (
                    <button
                      key={app.id}
                      type="button"
                      className="den-explore-app-card"
                      data-open={isOpen ? "" : undefined}
                      onClick={() => openOrFocusApp(app.slug)}
                    >
                      <div className="den-explore-app-card-top">
                        <span className="den-explore-app-icon" aria-hidden="true">
                          {app.iconUrl ? (
                            <img src={app.iconUrl} alt="" />
                          ) : (
                            <Icon name="grid" variant="duotone" size={22} />
                          )}
                        </span>
                        <div className="den-row" style={{ gap: "6px" }}>
                          {isOpen ? (
                            <Badge color="success" variant="filled" size="xs">
                              열림
                            </Badge>
                          ) : null}
                          <Badge
                            color={app.authMode === "oauth" ? "brand" : "neutral"}
                            variant="outlined"
                            size="xs"
                          >
                            {app.authMode === "oauth" ? "OAuth 2.0" : "무인증"}
                          </Badge>
                        </div>
                      </div>
                      <div className="den-explore-app-card-body">
                        <strong className="den-explore-app-title">{app.title}</strong>
                        <p className="den-explore-app-desc">{app.description}</p>
                      </div>
                      <div className="den-explore-app-card-foot">
                        <span className="den-mono">/{app.slug}</span>
                        <span className="den-explore-app-open-label">
                          {isOpen ? "탭으로 이동" : "새 탭으로 열기"}
                          <Icon name="arrow-right" size={12} />
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {openTabs.map((tab) => {
          const meta = appBySlug.get(tab.slug);
          const active = activeTabId === tab.slug;
          const src = meta ? buildIframeSrc(meta.launchUrl, tab.deepLinkPath) : null;
          return (
            <div key={tab.slug} className="den-explore-tab-panel" hidden={!active}>
              {src ? (
                <iframe
                  key={`${src}-${tab.reloadNonce}`}
                  ref={(el) => {
                    if (el) iframeMapRef.current.set(tab.slug, el);
                    else iframeMapRef.current.delete(tab.slug);
                  }}
                  src={src}
                  title={meta?.title ?? tab.slug}
                  className="den-app-host-iframe"
                  sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-downloads"
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              ) : (
                <div className="den-app-host-state">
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
