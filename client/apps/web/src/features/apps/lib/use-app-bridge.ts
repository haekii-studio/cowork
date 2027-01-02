import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@haekii-studio/ui-react";
import { fellowApi, fellowQueryKeys } from "@/shared/api/fellow-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { AppDetailView, OAuthScope } from "@/shared/api/types";
import type { PendingOAuthConsent } from "../oauth-consent-dialog";

type BridgeNamespace = "fellow" | "cowork" | "den";

const VALID_SCOPES = new Set<string>([
  "identity:read",
  "notifications:write",
  "files:read",
  "files:write",
  "ontology:read",
]);

export function safeGetOrigin(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export function safeGetHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function buildAppIframeSrc(baseUrl: string, deepLinkPath?: string): string {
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

export function createPreviewConsent(app: AppDetailView): PendingOAuthConsent | null {
  if (app.authMode !== "oauth" || !app.oauthClientId) return null;
  const origin = app.allowedOrigins[0] ?? safeGetOrigin(app.launchUrl);
  if (!origin) return null;
  return {
    appSlug: app.slug,
    appTitle: app.title,
    appIconUrl: app.iconUrl,
    origin,
    clientId: app.oauthClientId,
    scopes: app.requestedScopes.length > 0 ? app.requestedScopes : ["identity:read"],
    codeChallenge: "preview_pkce_challenge_43_chars_minimum_length_ok",
    state: "preview",
  };
}

export interface AppBridgeTarget {
  slug: string;
  app: AppDetailView | null | undefined;
  allowedOrigins: readonly string[];
  deepLinkPath?: string | null;
  iframe: HTMLIFrameElement | null;
}

interface UseAppBridgeOptions {
  resolvedMode: "light" | "dark";
  user: { id: string; displayName: string; role: string };
  resolveTargetBySource: (source: MessageEventSource | null) => AppBridgeTarget | null;
  getIframeBySlug: (slug: string) => HTMLIFrameElement | null;
  activeDeepLink?: {
    slug: string;
    path?: string;
    fallbackOrigin?: string | null;
  };
  effectiveConsent: PendingOAuthConsent | null;
  onAuthRequest: (consent: PendingOAuthConsent) => void;
  onConsentSettled: () => void;
}

/**
 * 단일 인앱 호스트(`InAppHost`, `/apps/$slug`)와 멀티탭 워크스페이스(`/explore`)가
 * 공통으로 사용하는 `postMessage` · OAuth 2.0 PKCE 동의 브리지 훅입니다.
 */
export function useAppBridge({
  resolvedMode,
  user,
  resolveTargetBySource,
  getIframeBySlug,
  activeDeepLink,
  effectiveConsent,
  onAuthRequest,
  onConsentSettled,
}: UseAppBridgeOptions) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const connectedOriginsRef = useRef<Map<string, string>>(new Map());
  const bridgeNsMapRef = useRef<Map<string, BridgeNamespace>>(new Map());
  const [connectedSlugs, setConnectedSlugs] = useState<ReadonlySet<string>>(() => new Set());
  const [consentSubmitting, setConsentSubmitting] = useState(false);

  const resolveTargetRef = useRef(resolveTargetBySource);
  const getIframeRef = useRef(getIframeBySlug);
  const userRef = useRef(user);
  const modeRef = useRef(resolvedMode);
  const onAuthRequestRef = useRef(onAuthRequest);
  const toastRef = useRef(toast);

  useEffect(() => {
    resolveTargetRef.current = resolveTargetBySource;
    getIframeRef.current = getIframeBySlug;
    userRef.current = user;
    modeRef.current = resolvedMode;
    onAuthRequestRef.current = onAuthRequest;
    toastRef.current = toast;
  }, [resolveTargetBySource, getIframeBySlug, user, resolvedMode, onAuthRequest, toast]);

  const postToWindow = useCallback(
    (win: Window | null | undefined, message: Record<string, unknown>, targetOrigin: string) => {
      if (!win) return;
      win.postMessage(message, targetOrigin);
    },
    [],
  );

  const disconnectSlug = useCallback((slug: string) => {
    connectedOriginsRef.current.delete(slug);
    bridgeNsMapRef.current.delete(slug);
    setConnectedSlugs((prev) => {
      if (!prev.has(slug)) return prev;
      const next = new Set(prev);
      next.delete(slug);
      return next;
    });
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const target = resolveTargetRef.current(event.source);
      if (!target || !target.iframe || event.source !== target.iframe.contentWindow) return;
      if (!target.allowedOrigins.includes(event.origin)) return;

      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data !== "object" || typeof data.type !== "string") return;

      const frameWin = target.iframe.contentWindow;
      if (!frameWin) return;

      if (
        data.type === "fellow:app:ready" ||
        data.type === "cowork:app:ready" ||
        data.type === "den:app:ready"
      ) {
        const ns: BridgeNamespace = data.type.startsWith("fellow:")
          ? "fellow"
          : data.type.startsWith("cowork:")
            ? "cowork"
            : "den";
        bridgeNsMapRef.current.set(target.slug, ns);
        connectedOriginsRef.current.set(target.slug, event.origin);
        setConnectedSlugs((prev) => {
          if (prev.has(target.slug)) return prev;
          const next = new Set(prev);
          next.add(target.slug);
          return next;
        });

        const currentUser = userRef.current;
        postToWindow(
          frameWin,
          {
            type: `${ns}:host:init`,
            payload: {
              fellowOrigin: window.location.origin,
              coworkOrigin: window.location.origin,
              denOrigin: window.location.origin,
              appSlug: target.slug,
              mode: modeRef.current,
              deepLinkPath: target.deepLinkPath ?? null,
              user: {
                id: currentUser.id,
                displayName: currentUser.displayName,
                role: currentUser.role,
              },
            },
          },
          event.origin,
        );
        return;
      }

      if (
        (data.type === "fellow:app:toast" ||
          data.type === "cowork:app:toast" ||
          data.type === "den:app:toast") &&
        typeof data.title === "string"
      ) {
        const color =
          data.color === "success" || data.color === "warning" || data.color === "danger"
            ? data.color
            : "neutral";
        toastRef.current.show({ title: data.title, color });
        return;
      }

      if (
        data.type === "fellow:app:auth-request" ||
        data.type === "cowork:app:auth-request" ||
        data.type === "den:app:auth-request"
      ) {
        const ns: BridgeNamespace = data.type.startsWith("fellow:")
          ? "fellow"
          : data.type.startsWith("cowork:")
            ? "cowork"
            : "den";
        bridgeNsMapRef.current.set(target.slug, ns);
        const state = typeof data.state === "string" ? data.state : undefined;
        const app = target.app;

        if (!app || app.authMode !== "oauth" || !app.oauthClientId) {
          postToWindow(
            frameWin,
            {
              type: `${ns}:host:auth-response`,
              state,
              error: "이 앱은 OAuth 인증을 사용하지 않습니다.",
            },
            event.origin,
          );
          return;
        }

        const rawClientId = typeof data.clientId === "string" ? data.clientId : app.oauthClientId;
        if (rawClientId !== app.oauthClientId) {
          postToWindow(
            frameWin,
            {
              type: `${ns}:host:auth-response`,
              state,
              error: "클라이언트 식별자가 일치하지 않습니다.",
            },
            event.origin,
          );
          return;
        }

        const codeChallenge = typeof data.codeChallenge === "string" ? data.codeChallenge : "";
        if (!codeChallenge) {
          postToWindow(
            frameWin,
            {
              type: `${ns}:host:auth-response`,
              state,
              error: "PKCE codeChallenge가 누락되었습니다.",
            },
            event.origin,
          );
          return;
        }

        const rawScopes = Array.isArray(data.scopes)
          ? data.scopes.filter((s): s is OAuthScope => typeof s === "string" && VALID_SCOPES.has(s))
          : app.requestedScopes;

        onAuthRequestRef.current({
          appSlug: app.slug,
          appTitle: app.title,
          appIconUrl: app.iconUrl,
          origin: event.origin,
          clientId: rawClientId,
          scopes: rawScopes.length > 0 ? rawScopes : ["identity:read"],
          codeChallenge,
          redirectUri: typeof data.redirectUri === "string" ? data.redirectUri : undefined,
          state,
        });
      }
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [postToWindow]);

  // 연결된 모든 인앱에 라이트/다크 모드 변경 전달
  useEffect(() => {
    for (const [slug, origin] of connectedOriginsRef.current.entries()) {
      const win = getIframeRef.current(slug)?.contentWindow;
      if (!win) continue;
      const ns = bridgeNsMapRef.current.get(slug) ?? "fellow";
      postToWindow(win, { type: `${ns}:host:theme`, payload: { mode: resolvedMode } }, origin);
    }
  }, [resolvedMode, postToWindow]);

  // 단일 호스트에서 딥링크가 변경되면 재로딩 없이 경로 전달
  const deepLinkSlug = activeDeepLink?.slug;
  const deepLinkPath = activeDeepLink?.path;
  const deepLinkFallbackOrigin = activeDeepLink?.fallbackOrigin;
  useEffect(() => {
    if (!deepLinkSlug || !deepLinkPath || !connectedSlugs.has(deepLinkSlug)) return;
    const targetOrigin = connectedOriginsRef.current.get(deepLinkSlug) ?? deepLinkFallbackOrigin;
    if (!targetOrigin) return;
    const ns = bridgeNsMapRef.current.get(deepLinkSlug) ?? "fellow";
    postToWindow(
      getIframeRef.current(deepLinkSlug)?.contentWindow,
      { type: `${ns}:host:deeplink`, path: deepLinkPath },
      targetOrigin,
    );
  }, [connectedSlugs, deepLinkSlug, deepLinkPath, deepLinkFallbackOrigin, postToWindow]);

  const handleConsentDecision = useCallback(
    async (decision: "approve" | "deny") => {
      if (!effectiveConsent) return;
      const ns = bridgeNsMapRef.current.get(effectiveConsent.appSlug) ?? "fellow";
      const targetWin = getIframeRef.current(effectiveConsent.appSlug)?.contentWindow;

      if (decision === "deny") {
        postToWindow(
          targetWin,
          {
            type: `${ns}:host:auth-response`,
            error: "access_denied",
            state: effectiveConsent.state,
          },
          effectiveConsent.origin,
        );
        onConsentSettled();
        return;
      }

      setConsentSubmitting(true);
      try {
        const res = await fellowApi.oauth.authorizeDecide({
          clientId: effectiveConsent.clientId,
          scopes: effectiveConsent.scopes,
          codeChallenge: effectiveConsent.codeChallenge,
          codeChallengeMethod: "S256",
          redirectUri: effectiveConsent.redirectUri,
          approve: true,
        });

        if (res.status === "authorized" && res.code) {
          postToWindow(
            targetWin,
            {
              type: `${ns}:host:auth-response`,
              code: res.code,
              state: effectiveConsent.state,
            },
            effectiveConsent.origin,
          );
          void queryClient.invalidateQueries({ queryKey: fellowQueryKeys.oauthGrants });
          toastRef.current.show({
            title: `${effectiveConsent.appTitle} 계정 연결을 승인했습니다.`,
            color: "success",
          });
        }
        onConsentSettled();
      } catch (err) {
        toastRef.current.show({
          title: err instanceof ProblemDetailsError ? err.message : "승인 처리에 실패했습니다.",
          color: "danger",
        });
      } finally {
        setConsentSubmitting(false);
      }
    },
    [effectiveConsent, onConsentSettled, postToWindow, queryClient],
  );

  return {
    consentSubmitting,
    handleConsentDecision,
    disconnectSlug,
  };
}
