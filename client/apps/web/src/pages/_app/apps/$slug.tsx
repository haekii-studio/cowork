import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Spinner, useToast } from "@haekii-studio/ui-react";
import { useCoworkTheme } from "@/app/providers/theme-store";
import {
  OAuthConsentDialog,
  type PendingOAuthConsent,
} from "@/features/apps/oauth-consent-dialog";
import { resolveAppTileColor } from "@/features/workspace/workspace-app-rail";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { prefetchQuiet } from "@/shared/api/prefetch";
import type { OAuthScope } from "@/shared/api/types";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";

const VALID_SCOPES = new Set<string>([
  "identity:read",
  "notifications:write",
  "files:read",
  "files:write",
  "ontology:read",
]);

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

function getHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export const Route = createFileRoute("/_app/apps/$slug")({
  validateSearch: (search: Record<string, unknown>): { path?: string; consent?: string } => ({
    path:
      typeof search.path === "string" && search.path.startsWith("/") ? search.path : undefined,
    consent: String(search.consent ?? "") === "1" ? "1" : undefined,
  }),
  loader: ({ context, params }) =>
    Promise.all([
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.apps,
        queryFn: () => coworkApi.apps.list(),
      }),
      prefetchQuiet(context.queryClient, {
        queryKey: coworkQueryKeys.appDetail(params.slug),
        queryFn: () => coworkApi.apps.get(params.slug),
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
  const { scheme } = useCoworkTheme();
  const queryClient = useQueryClient();
  const toast = useToast();

  const resolvedMode: "light" | "dark" =
    scheme === "system"
      ? typeof window !== "undefined" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : scheme;

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const connectedOriginRef = useRef<string | null>(null);
  const bridgeNsRef = useRef<"cowork" | "den">("cowork");
  const [reloadNonce, setReloadNonce] = useState(0);
  const [pendingConsent, setPendingConsent] = useState<PendingOAuthConsent | null>(null);
  const [previewDismissed, setPreviewDismissed] = useState(false);
  const [consentSubmitting, setConsentSubmitting] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);

  const appsQuery = useQuery({
    queryKey: coworkQueryKeys.apps,
    queryFn: () => coworkApi.apps.list(),
    staleTime: 30_000,
  });

  const appDetailQuery = useQuery({
    queryKey: coworkQueryKeys.appDetail(slug),
    queryFn: () => coworkApi.apps.get(slug),
  });

  const app = appDetailQuery.data;
  const allApps = useMemo(
    () => (appsQuery.data ?? []).filter((a) => a.approvalStatus !== "pending_install"),
    [appsQuery.data],
  );
  const iframeSrc = useMemo(
    () => (app ? buildIframeSrc(app.launchUrl, deepLinkPath) : null),
    [app, deepLinkPath],
  );
  const allowedOriginSet = useMemo(() => new Set(app?.allowedOrigins ?? []), [app?.allowedOrigins]);

  const postToApp = useCallback((message: Record<string, unknown>, targetOrigin: string) => {
    iframeRef.current?.contentWindow?.postMessage(message, targetOrigin);
  }, []);

  useEffect(() => {
    if (!app) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (!allowedOriginSet.has(event.origin)) return;
      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data !== "object" || typeof data.type !== "string") return;

      if (data.type === "cowork:app:ready" || data.type === "den:app:ready") {
        const ns = data.type.startsWith("cowork:") ? "cowork" : "den";
        bridgeNsRef.current = ns;
        connectedOriginRef.current = event.origin;
        postToApp(
          {
            type: `${ns}:host:init`,
            payload: {
              coworkOrigin: window.location.origin,
              denOrigin: window.location.origin,
              appSlug: slug,
              mode: resolvedMode,
              deepLinkPath: deepLinkPath ?? null,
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
        bridgeNsRef.current = data.type.startsWith("cowork:") ? "cowork" : "den";
        if (app.authMode !== "oauth" || !app.oauthClientId) return;
        const rawClientId = typeof data.clientId === "string" ? data.clientId : app.oauthClientId;
        const rawScopes = Array.isArray(data.scopes)
          ? data.scopes.filter((s): s is OAuthScope => typeof s === "string" && VALID_SCOPES.has(s))
          : app.requestedScopes;
        const codeChallenge = typeof data.codeChallenge === "string" ? data.codeChallenge : "";
        if (!codeChallenge) return;

        setPendingConsent({
          appSlug: app.slug,
          appTitle: app.title,
          appIconUrl: app.iconUrl,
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
  }, [app, allowedOriginSet, deepLinkPath, postToApp, resolvedMode, slug, toast, user.displayName, user.id, user.role]);

  useEffect(() => {
    const targetOrigin = connectedOriginRef.current ?? app?.allowedOrigins[0];
    if (!targetOrigin) return;
    postToApp({ type: `${bridgeNsRef.current}:host:theme`, payload: { mode: resolvedMode } }, targetOrigin);
  }, [app, postToApp, resolvedMode]);

  const effectiveConsent: PendingOAuthConsent | null = useMemo(() => {
    if (pendingConsent) return pendingConsent;
    if (
      routeConsent !== "1" ||
      previewDismissed ||
      !app ||
      app.authMode !== "oauth" ||
      !app.oauthClientId
    ) {
      return null;
    }
    return {
      appSlug: app.slug,
      appTitle: app.title,
      appIconUrl: app.iconUrl,
      origin: app.allowedOrigins[0] ?? new URL(app.launchUrl).origin,
      clientId: app.oauthClientId,
      scopes: app.requestedScopes.length > 0 ? app.requestedScopes : ["identity:read"],
      codeChallenge: "preview_pkce_challenge_43_chars_minimum_length_ok",
      state: "preview",
    };
  }, [pendingConsent, routeConsent, previewDismissed, app]);

  const handleConsentDecision = async (decision: "approve" | "deny") => {
    if (!effectiveConsent) return;
    if (decision === "deny") {
      postToApp(
        {
          type: `${bridgeNsRef.current}:host:auth-response`,
          error: "access_denied",
          state: effectiveConsent.state,
        },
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
        postToApp(
          {
            type: `${bridgeNsRef.current}:host:auth-response`,
            code: res.code,
            state: effectiveConsent.state,
          },
          effectiveConsent.origin,
        );
        void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.oauthGrants });
        toast.show({
          title: `${effectiveConsent.appTitle} 계정 연결을 승인했어요.`,
          color: "success",
        });
      }
      setPendingConsent(null);
      setPreviewDismissed(true);
    } catch (err) {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "승인 처리에 실패했어요.",
        color: "danger",
      });
    } finally {
      setConsentSubmitting(false);
    }
  };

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
              {getHostname(app.launchUrl)}
            </span>
          ) : null}
          {app?.authMode === "oauth" ? (
            <span className="px-1.5 py-[1px] rounded-[4px] bg-success-quiet text-success-on-quiet text-[10.5px] font-medium shrink-0">
              Cowork SSO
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

      {/* 모바일 48px 상단 바 + 제품 스위처 */}
      <header className="relative flex md:hidden h-12 px-4 bg-surface-raised border-b border-surface items-center justify-between shrink-0 z-20">
        <button
          type="button"
          className="inline-flex items-center gap-2 text-[13px] font-medium text-normal min-w-0"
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

        <div className="flex items-center gap-2 shrink-0">
          {app?.authMode === "oauth" ? (
            <span className="px-1.5 py-[1px] rounded-[4px] bg-success-quiet text-success-on-quiet text-[10.5px] font-medium">
              SSO
            </span>
          ) : null}
          <button
            type="button"
            className="w-7 h-7 rounded-[6px] inline-flex items-center justify-center text-quiet"
            aria-label="새로고침"
            onClick={() => setReloadNonce((n) => n + 1)}
          >
            <Icon name="refresh" size={15} />
          </button>
        </div>

        {switcherOpen ? (
          <div className="absolute left-3 top-11 w-[220px] cowork-menu-popover z-30">
            <Link
              to="/explore"
              className="cowork-menu-item"
              onClick={() => setSwitcherOpen(false)}
            >
              <Icon name="widget-4" size={15} className="text-quiet" />
              <span>전체 제품 보기</span>
            </Link>
            {allApps.length > 0 ? <div className="h-px bg-[var(--hkui-sys-color-surface-border)] my-1 mx-1.5" /> : null}
            {allApps.map((item) => (
              <Link
                key={item.slug}
                to="/apps/$slug"
                params={{ slug: item.slug }}
                className="cowork-menu-item"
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

      <div className="flex-1 min-h-0 flex pb-[82px] md:pb-0">
        {appDetailQuery.isLoading ? (
          <div className="flex-1 flex items-center justify-center">
            <Spinner label="외부 제품 연결 중" />
          </div>
        ) : appDetailQuery.isError || !app || !iframeSrc ? (
          <div className="flex-1 flex items-center justify-center p-8">
            <CoworkEmptyState
              stage
              kind="not-found"
              title="외부 제품을 불러오지 못했어요"
              description="제품이 등록되어 있는지, 접근 권한이 있는지 확인해 주세요."
              actions={
                <Link to="/explore" className="cowork-btn-secondary">
                  제품 목록으로 이동
                </Link>
              }
            />
          </div>
        ) : (
          <iframe
            key={`${iframeSrc}-${reloadNonce}`}
            ref={iframeRef}
            src={iframeSrc}
            title={app.title}
            className="w-full h-full border-0 bg-surface"
            sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-downloads"
            referrerPolicy="strict-origin-when-cross-origin"
          />
        )}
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
