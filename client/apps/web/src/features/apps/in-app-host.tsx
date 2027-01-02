import { useCallback, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Badge, Button, Spinner, Tooltip, useToast } from "@haekii-studio/ui-react";
import { useFellowTheme } from "@/shared/model/theme-store";
import { fellowApi, fellowQueryKeys, meQueryOptions } from "@/shared/api/fellow-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { isAdminRole } from "@/shared/lib/permissions";
import {
  patchAppsPinnedCache,
  restoreAppsCaches,
  snapshotAppsCaches,
} from "@/shared/lib/optimistic-apps";
import { FellowEmptyState } from "@/shared/ui/fellow-empty-state";
import { Icon } from "@/shared/ui/icon";
import { Page } from "@/shared/ui/layout/page";
import {
  buildAppIframeSrc,
  createPreviewConsent,
  useAppBridge,
} from "./lib/use-app-bridge";
import { buildAppIframeAllow } from "./lib/app-iframe-allow";
import { OAuthConsentDialog, type PendingOAuthConsent } from "./oauth-consent-dialog";

interface InAppHostProps {
  slug: string;
  mode: "user" | "admin";
  deepLinkPath?: string;
  initialConsentPreview?: boolean;
}

export function InAppHost({
  slug,
  mode,
  deepLinkPath,
  initialConsentPreview = false,
}: InAppHostProps) {
  const { data: user } = useSuspenseQuery(meQueryOptions());
  const { scheme } = useFellowTheme();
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
  const [reloadNonce, setReloadNonce] = useState(0);
  const [pendingConsent, setPendingConsent] = useState<PendingOAuthConsent | null>(null);
  const [previewDismissed, setPreviewDismissed] = useState(false);

  const appQuery = useQuery({
    queryKey: fellowQueryKeys.appDetail(slug),
    queryFn: () => fellowApi.apps.get(slug),
  });

  const app = appQuery.data;

  const targetBaseUrl = mode === "admin" ? app?.adminUrl ?? null : app?.launchUrl ?? null;
  const iframeSrc = useMemo(
    () => (targetBaseUrl ? buildAppIframeSrc(targetBaseUrl, deepLinkPath) : null),
    [targetBaseUrl, deepLinkPath],
  );

  const allowedOrigins = useMemo(() => app?.allowedOrigins ?? [], [app?.allowedOrigins]);

  const effectiveConsent: PendingOAuthConsent | null = useMemo(() => {
    if (pendingConsent) return pendingConsent;
    if (!initialConsentPreview || previewDismissed || !app) return null;
    return createPreviewConsent(app);
  }, [pendingConsent, initialConsentPreview, previewDismissed, app]);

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

  const pinMutation = useMutation({
    mutationFn: (nextPinned: boolean) =>
      fellowApi.apps.install(slug, { scope: "personal", pinned: nextPinned }),
    onMutate: async (nextPinned: boolean) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: fellowQueryKeys.appDetail(slug) }),
        queryClient.cancelQueries({ queryKey: fellowQueryKeys.apps }),
      ]);
      const snapshot = snapshotAppsCaches(queryClient, slug);
      patchAppsPinnedCache(queryClient, slug, nextPinned);
      return { snapshot };
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(fellowQueryKeys.appDetail(slug), updated);
      toast.show({
        title: updated.pinned ? "사이드바에 앱을 고정했어요." : "앱 고정을 해제했어요.",
        color: "success",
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
            : "앱 고정 상태를 변경하지 못했어요. 잠시 후 다시 시도해 주세요.",
        color: "danger",
      });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: fellowQueryKeys.apps });
    },
  });

  const crumbs =
    mode === "admin"
      ? [
          { label: "운영 · 관리", to: "/admin/branding" as const },
          { label: app ? `${app.title} 관리` : slug },
        ]
      : [
          { label: "플러그인", to: "/plugins" as const },
          { label: app?.title ?? slug },
        ];

  return (
    <Page
      crumbs={crumbs}
      maxWidth="full"
      actions={
        app ? (
          <div className="fellow-row" style={{ gap: "var(--hkui-sys-space-2xs)" }}>
            {deepLinkPath ? (
              <Badge variant="outlined" size="xs" className="fellow-desktop-only fellow-mono">
                {deepLinkPath}
              </Badge>
            ) : null}
            <Badge
              color={app.authMode === "oauth" ? "brand" : "neutral"}
              variant="filled"
              size="xs"
              className="fellow-desktop-only"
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
                <span className="fellow-desktop-only">앱 관리</span>
              </Button>
            ) : null}
            {mode === "admin" ? (
              <Button
                variant="outlined"
                size="s"
                start={<Icon name="compass" size={14} />}
                render={<Link to="/plugins/$slug" params={{ slug: app.slug }} search={{ itemType: "app" }} />}
              >
                <span className="fellow-desktop-only">플러그인 상세</span>
              </Button>
            ) : null}
            {mode === "user" ? (
              <Tooltip content={app.pinned ? "사이드바 고정 해제" : "사이드바에 고정"}>
                <Button
                  variant={app.pinned ? "filled" : "plain"}
                  size="s"
                  className="fellow-header-icon-btn"
                  aria-label={app.pinned ? "사이드바 고정 해제" : "사이드바에 고정"}
                  aria-busy={pinMutation.isPending}
                  onClick={() => {
                    if (pinMutation.isPending) return;
                    pinMutation.mutate(!app.pinned);
                  }}
                >
                  <Icon
                    name="bookmark"
                    variant={app.pinned ? "solid" : "linear"}
                    size={16}
                    className={pinMutation.isPending ? "fellow-presence-syncing" : undefined}
                  />
                </Button>
              </Tooltip>
            ) : null}
            <Tooltip content="새로고침">
              <Button
                variant="plain"
                size="s"
                className="fellow-header-icon-btn fellow-desktop-only"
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
                  className="fellow-header-icon-btn fellow-desktop-only"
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
        <div className="fellow-app-host-state">
          <Spinner label="인앱 불러오는 중" />
        </div>
      ) : appQuery.isError ? (
        <div className="fellow-app-host-state">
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
              <FellowEmptyState
                stage
                kind={kind}
                title={title}
                description={description}
                actions={
                  status === 403 || status === 404 ? (
                    <Button variant="outlined" size="s" render={<Link to="/plugins" />}>
                      플러그인으로 돌아가기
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
        <div className="fellow-app-host-state">
          <FellowEmptyState
            stage
            kind={mode === "admin" ? "no-access" : "not-found"}
            title={
              mode === "admin"
                ? "이 인앱은 별도 관리 화면을 제공하지 않습니다"
                : "인앱 실행 주소를 찾을 수 없습니다"
            }
            description="플러그인에서 인앱 설정을 확인해 주세요."
            actions={
              <Button variant="outlined" size="s" render={<Link to="/plugins" />}>
                플러그인으로 돌아가기
              </Button>
            }
          />
        </div>
      ) : (() => {
        // 관리 화면은 녹음 용도가 아니므로 기기 권한을 위임하지 않습니다.
        const iframeAllow =
          mode === "admin" ? undefined : buildAppIframeAllow(app.browserPermissions);
        return (
          <div className="fellow-app-host-frame-wrap">
            <iframe
              key={`${iframeSrc}-${reloadNonce}-${iframeAllow ?? ""}`}
              ref={iframeRef}
              src={iframeSrc}
              title={mode === "admin" ? `${app.title} 관리` : app.title}
              className="fellow-app-host-iframe"
              sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-downloads"
              allow={iframeAllow}
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
        );
      })()}

      <OAuthConsentDialog
        request={effectiveConsent}
        submitting={consentSubmitting}
        onApprove={() => void handleConsentDecision("approve")}
        onDeny={() => void handleConsentDecision("deny")}
      />
    </Page>
  );
}
