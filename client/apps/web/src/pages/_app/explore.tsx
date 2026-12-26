import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Badge, Button, Spinner, TextField, Tooltip, useToast } from "@haekii-studio/ui-react";
import { useCoworkTheme } from "@/app/providers/theme-store";
import { OAuthConsentDialog, type PendingOAuthConsent } from "@/features/apps/oauth-consent-dialog";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { prefetchQuiet } from "@/shared/api/prefetch";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  AppCapability,
  AppDetailView,
  AppSummaryView,
  OAuthScope,
} from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { usePageChrome } from "@/shared/ui/layout/page-chrome";

const LAUNCHER_TAB_ID = "__launcher__";
const OPEN_TABS_KEY = "cowork:explore:open-tabs:v1";

const VALID_SCOPES = new Set<string>([
  "identity:read",
  "notifications:write",
  "files:read",
  "files:write",
  "ontology:read",
]);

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
  const [consentSubmitting, setConsentSubmitting] = useState(false);

  const iframeMapRef = useRef<Map<string, HTMLIFrameElement>>(new Map());
  const connectedOriginsRef = useRef<Map<string, string>>(new Map());
  const bridgeNsMapRef = useRef<Map<string, "cowork" | "den">>(new Map());
  const detailCacheRef = useRef<Map<string, AppDetailView>>(new Map());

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
    onSuccess: ({ nextFavorited }) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.appFavorites }),
      ]);
      toast.show({
        title: nextFavorited
          ? "즐겨찾기에 추가했습니다. 데스크탑 사이드바에서도 바로 열 수 있습니다."
          : "즐겨찾기에서 해제했습니다.",
        color: nextFavorited ? "success" : "neutral",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "즐겨찾기 변경에 실패했습니다.",
        color: "danger",
      });
    },
  });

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
      connectedOriginsRef.current.delete(slug);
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

      if (data.type === "cowork:app:ready" || data.type === "den:app:ready") {
        const ns = data.type.startsWith("cowork:") ? "cowork" : "den";
        bridgeNsMapRef.current.set(matchedSlug, ns);
        connectedOriginsRef.current.set(matchedSlug, event.origin);
        const tab = openTabs.find((t) => t.slug === matchedSlug);
        frameWin.postMessage(
          {
            type: `${ns}:host:init`,
            payload: {
              coworkOrigin: window.location.origin,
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

      if (
        (data.type === "cowork:app:toast" || data.type === "den:app:toast") &&
        typeof data.title === "string"
      ) {
        const color =
          data.color === "success" || data.color === "warning" || data.color === "danger"
            ? data.color
            : "neutral";
        toast.show({ title: data.title, color });
        return;
      }

      if (data.type === "cowork:app:auth-request" || data.type === "den:app:auth-request") {
        const ns = data.type.startsWith("cowork:") ? "cowork" : "den";
        bridgeNsMapRef.current.set(matchedSlug, ns);
        const detail = appDetail;
        if (!detail || detail.authMode !== "oauth" || !detail.oauthClientId) {
          frameWin.postMessage(
            {
              type: `${ns}:host:auth-response`,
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

  useEffect(() => {
    for (const [slug, origin] of connectedOriginsRef.current.entries()) {
      const win = iframeMapRef.current.get(slug)?.contentWindow;
      if (win) {
        const ns = bridgeNsMapRef.current.get(slug) ?? "cowork";
        win.postMessage({ type: `${ns}:host:theme`, payload: { mode: resolvedMode } }, origin);
      }
    }
  }, [resolvedMode]);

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
      const ns = bridgeNsMapRef.current.get(effectiveConsent.appSlug) ?? "cowork";
      targetWin?.postMessage(
        { type: `${ns}:host:auth-response`, error: "access_denied", state: effectiveConsent.state },
        effectiveConsent.origin,
      );
      setPendingConsent(null);
      setPreviewDismissed(true);
      return;
    }

    setConsentSubmitting(true);
    try {
      const res = await coworkApi.oauth.authorizeDecide({
        clientId: effectiveConsent.clientId,
        scopes: effectiveConsent.scopes,
        codeChallenge: effectiveConsent.codeChallenge,
        codeChallengeMethod: "S256",
        redirectUri: effectiveConsent.redirectUri,
        approve: true,
      });
      if (res.status === "authorized" && res.code) {
        const ns = bridgeNsMapRef.current.get(effectiveConsent.appSlug) ?? "cowork";
        targetWin?.postMessage(
          { type: `${ns}:host:auth-response`, code: res.code, state: effectiveConsent.state },
          effectiveConsent.origin,
        );
        void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.oauthGrants });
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
                  favoriteMutation.mutate({ slug: app.slug, favorited: Boolean(app.favorited) });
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
                    favoriteMutation.mutate({
                      slug: activeSummary.slug,
                      favorited: Boolean(activeSummary.favorited),
                    })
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
          const src = meta ? buildIframeSrc(meta.launchUrl, tab.deepLinkPath) : null;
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
