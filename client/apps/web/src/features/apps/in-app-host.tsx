import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Badge, Button, Spinner, Tooltip, useToast } from "@haekii-studio/ui-react";
import { useCoworkTheme } from "@/app/providers/theme-store";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { OAuthScope } from "@/shared/api/types";
import { isAdminRole } from "@/shared/lib/permissions";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import { OAuthConsentDialog, type PendingOAuthConsent } from "./oauth-consent-dialog";

interface InAppHostProps {
  slug: string;
  mode: "user" | "admin";
  deepLinkPath?: string;
  initialConsentPreview?: boolean;
}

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

export function InAppHost({
  slug,
  mode,
  deepLinkPath,
  initialConsentPreview = false,
}: InAppHostProps) {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const { scheme } = useCoworkTheme();
  const resolvedMode: "light" | "dark" =
    scheme === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : scheme;
  const isAdmin = isAdminRole(user.role);
  const queryClient = useQueryClient();
  const toast = useToast();

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const connectedOriginRef = useRef<string | null>(null);
  const bridgeNsRef = useRef<"cowork" | "den">("cowork");
  const [reloadNonce, setReloadNonce] = useState(0);
  const [bridgeConnected, setBridgeConnected] = useState(false);
  const [pendingConsent, setPendingConsent] = useState<PendingOAuthConsent | null>(null);
  const [previewDismissed, setPreviewDismissed] = useState(false);
  const [consentSubmitting, setConsentSubmitting] = useState(false);

  const appQuery = useQuery({
    queryKey: coworkQueryKeys.appDetail(slug),
    queryFn: () => coworkApi.apps.get(slug),
  });

  const app = appQuery.data;

  const targetBaseUrl = mode === "admin" ? app?.adminUrl ?? null : app?.launchUrl ?? null;
  const iframeSrc = useMemo(
    () => (targetBaseUrl ? buildIframeSrc(targetBaseUrl, deepLinkPath) : null),
    [targetBaseUrl, deepLinkPath],
  );

  const allowedOriginSet = useMemo(() => new Set(app?.allowedOrigins ?? []), [app?.allowedOrigins]);

  const postToApp = useCallback(
    (message: Record<string, unknown>, targetOrigin: string) => {
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      win.postMessage(message, targetOrigin);
    },
    [],
  );

  const buildHostInitMessage = useCallback(
    () => {
      const ns = bridgeNsRef.current;
      return {
        type: `${ns}:host:init`,
        payload: {
          coworkOrigin: window.location.origin,
          denOrigin: window.location.origin,
          appSlug: slug,
          mode: resolvedMode,
          deepLinkPath: deepLinkPath ?? null,
          user: {
            id: user.id,
            displayName: user.displayName,
            role: user.role,
          },
        },
      };
    },
    [slug, resolvedMode, deepLinkPath, user.id, user.displayName, user.role],
  );

  useEffect(() => {
    if (!app) return;

    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (!allowedOriginSet.has(event.origin)) return;

      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data !== "object" || typeof data.type !== "string") return;

      if (data.type === "cowork:app:ready" || data.type === "den:app:ready") {
        bridgeNsRef.current = data.type.startsWith("cowork:") ? "cowork" : "den";
        connectedOriginRef.current = event.origin;
        setBridgeConnected(true);
        postToApp(buildHostInitMessage(), event.origin);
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
        bridgeNsRef.current = ns;
        if (app.authMode !== "oauth" || !app.oauthClientId) {
          postToApp(
            {
              type: `${ns}:host:auth-response`,
              state: typeof data.state === "string" ? data.state : undefined,
              error: "이 앱은 OAuth 인증을 사용하지 않습니다.",
            },
            event.origin,
          );
          return;
        }
        const rawClientId = typeof data.clientId === "string" ? data.clientId : app.oauthClientId;
        if (rawClientId !== app.oauthClientId) {
          postToApp(
            {
              type: `${ns}:host:auth-response`,
              state: typeof data.state === "string" ? data.state : undefined,
              error: "클라이언트 식별자가 일치하지 않습니다.",
            },
            event.origin,
          );
          return;
        }
        const rawScopes = Array.isArray(data.scopes)
          ? data.scopes.filter((s): s is OAuthScope => typeof s === "string" && VALID_SCOPES.has(s))
          : app.requestedScopes;
        const codeChallenge =
          typeof data.codeChallenge === "string" ? data.codeChallenge : "";
        if (!codeChallenge) {
          postToApp(
            {
              type: `${ns}:host:auth-response`,
              state: typeof data.state === "string" ? data.state : undefined,
              error: "PKCE codeChallenge가 누락되었습니다.",
            },
            event.origin,
          );
          return;
        }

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
  }, [app, allowedOriginSet, buildHostInitMessage, postToApp, toast]);

  // 딥링크가 변경되면 실행 중인 앱에 재로딩 없이 경로 전달
  useEffect(() => {
    if (!bridgeConnected || !deepLinkPath || !app?.allowedOrigins[0]) return;
    postToApp({ type: `${bridgeNsRef.current}:host:deeplink`, path: deepLinkPath }, app.allowedOrigins[0]);
  }, [bridgeConnected, deepLinkPath, app, postToApp]);

  // Cowork 라이트/다크 모드가 바뀌면 실행 중인 인앱에 즉시 전달
  useEffect(() => {
    const targetOrigin = connectedOriginRef.current ?? app?.allowedOrigins[0];
    if (!bridgeConnected || !targetOrigin) return;
    postToApp({ type: `${bridgeNsRef.current}:host:theme`, payload: { mode: resolvedMode } }, targetOrigin);
  }, [bridgeConnected, resolvedMode, app, postToApp]);

  const effectiveConsent: PendingOAuthConsent | null = useMemo(() => {
    if (pendingConsent) return pendingConsent;
    if (!initialConsentPreview || previewDismissed || !app || app.authMode !== "oauth" || !app.oauthClientId) {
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
  }, [pendingConsent, initialConsentPreview, previewDismissed, app]);

  const pinMutation = useMutation({
    mutationFn: (nextPinned: boolean) =>
      coworkApi.apps.install(slug, { scope: "personal", pinned: nextPinned }),
    onSuccess: (updated) => {
      queryClient.setQueryData(coworkQueryKeys.appDetail(slug), updated);
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.apps });
      toast.show({
        title: updated.pinned ? "사이드바에 앱을 고정했습니다." : "앱 고정을 해제했습니다.",
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: err instanceof ProblemDetailsError ? err.message : "앱 상태 변경에 실패했습니다.",
        color: "danger",
      });
    },
  });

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

  const crumbs =
    mode === "admin"
      ? [
          { label: "운영 · 관리", to: "/admin/git" as const },
          { label: app ? `${app.title} 관리` : slug },
        ]
      : [
          { label: "익스텐션", to: "/catalog" as const },
          { label: app?.title ?? slug },
        ];

  return (
    <Page
      crumbs={crumbs}
      maxWidth="full"
      actions={
        app ? (
          <div className="cowork-row" style={{ gap: "var(--hkui-sys-space-2xs)" }}>
            {deepLinkPath ? (
              <Badge variant="outlined" size="xs" className="cowork-desktop-only cowork-mono">
                {deepLinkPath}
              </Badge>
            ) : null}
            <Badge
              color={app.authMode === "oauth" ? "brand" : "neutral"}
              variant="filled"
              size="xs"
              className="cowork-desktop-only"
            >
              {app.authMode === "oauth" ? "OAuth 2.0" : "무인증"}
            </Badge>
            {mode === "user" && isAdmin && app.adminUrl ? (
              <Button
                variant="outlined"
                size="s"
                start={<Icon name="settings" size={14} />}
                render={<Link to="/admin/apps/$slug" params={{ slug: app.slug }} />}
              >
                <span className="cowork-desktop-only">앱 관리</span>
              </Button>
            ) : null}
            {mode === "admin" ? (
              <Button
                variant="outlined"
                size="s"
                start={<Icon name="compass" size={14} />}
                render={<Link to="/explore" search={{ app: app.slug }} />}
              >
                <span className="cowork-desktop-only">탐색에서 열기</span>
              </Button>
            ) : null}
            {mode === "user" ? (
              <Tooltip content={app.pinned ? "사이드바 고정 해제" : "사이드바에 고정"}>
                <Button
                  variant={app.pinned ? "filled" : "plain"}
                  size="s"
                  className="cowork-header-icon-btn"
                  aria-label={app.pinned ? "사이드바 고정 해제" : "사이드바에 고정"}
                  loading={pinMutation.isPending}
                  onClick={() => pinMutation.mutate(!app.pinned)}
                >
                  <Icon name="bookmark" variant={app.pinned ? "solid" : "linear"} size={16} />
                </Button>
              </Tooltip>
            ) : null}
            <Tooltip content="새로고침">
              <Button
                variant="plain"
                size="s"
                className="cowork-header-icon-btn cowork-desktop-only"
                aria-label="인앱 새로고침"
                onClick={() => setReloadNonce((n) => n + 1)}
              >
                <Icon name="refresh" size={16} />
              </Button>
            </Tooltip>
            {iframeSrc ? (
              <Tooltip content="새 창으로 열기">
                <Button
                  variant="plain"
                  size="s"
                  className="cowork-header-icon-btn cowork-desktop-only"
                  aria-label="새 창으로 열기"
                  render={<a href={iframeSrc} target="_blank" rel="noopener noreferrer" />}
                >
                  <Icon name="external-link" size={16} />
                </Button>
              </Tooltip>
            ) : null}
          </div>
        ) : null
      }
    >
      {appQuery.isLoading ? (
        <div className="cowork-app-host-state">
          <Spinner label="인앱 불러오는 중" />
        </div>
      ) : appQuery.isError ? (
        <div className="cowork-app-host-state">
          {(() => {
            const err = appQuery.error;
            const status = err instanceof ProblemDetailsError ? err.status : 0;
            const offline = typeof navigator !== "undefined" && !navigator.onLine;
            const kind = offline
              ? "offline"
              : status === 403
                ? "no-access"
                : status === 404
                  ? "not-found"
                  : "error";
            const title = offline
              ? "네트워크 연결이 끊어졌습니다"
              : status === 403
                ? "이 인앱에 접근할 권한이 없습니다"
                : status === 404
                  ? "인앱을 찾을 수 없습니다"
                  : "인앱 정보를 불러오지 못했습니다";
            const description =
              err instanceof ProblemDetailsError
                ? err.message
                : offline
                  ? "인터넷 연결이 복구되면 다시 시도해 주세요."
                  : "일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.";
            return (
              <CoworkEmptyState
                stage
                kind={kind}
                title={title}
                description={description}
                actions={
                  status === 403 || status === 404 ? (
                    <Button variant="outlined" size="s" render={<Link to="/catalog" />}>
                      익스텐션으로 돌아가기
                    </Button>
                  ) : (
                    <Button variant="outlined" size="s" onClick={() => void appQuery.refetch()}>
                      다시 시도
                    </Button>
                  )
                }
              />
            );
          })()}
        </div>
      ) : !app || !iframeSrc ? (
        <div className="cowork-app-host-state">
          <CoworkEmptyState
            stage
            kind={mode === "admin" ? "no-access" : "not-found"}
            title={
              mode === "admin"
                ? "이 인앱은 별도 관리 화면을 제공하지 않습니다"
                : "인앱 실행 주소를 찾을 수 없습니다"
            }
            description="익스텐션에서 인앱 설정을 확인해 주세요."
            actions={
              <Button variant="outlined" size="s" render={<Link to="/catalog" />}>
                익스텐션으로 돌아가기
              </Button>
            }
          />
        </div>
      ) : (
        <div className="cowork-app-host-frame-wrap">
          <iframe
            key={`${iframeSrc}-${reloadNonce}`}
            ref={iframeRef}
            src={iframeSrc}
            title={mode === "admin" ? `${app.title} 관리` : app.title}
            className="cowork-app-host-iframe"
            sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-downloads"
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
      )}

      <OAuthConsentDialog
        request={effectiveConsent}
        submitting={consentSubmitting}
        onApprove={() => void handleConsentDecision("approve")}
        onDeny={() => void handleConsentDecision("deny")}
      />
    </Page>
  );
}
