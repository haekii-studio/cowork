import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, useToast } from "@haekii-studio/ui-react";
import { extractNotifyPrefs, useMyPreferencesQuery } from "@/features/account";
import { subscribeCurrentBrowserPush } from "@/features/notifications";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import {
  getBrowserNotificationPermission,
  isWebPushSupported,
} from "@/shared/platform/notification-adapter";
import {
  dismissInstallBanner,
  dismissPushOnboardingBanner,
  triggerNativeInstallPrompt,
  usePwaInstallState,
} from "@/shared/platform/pwa-install-store";
import { isDesktopRuntime } from "@/shared/platform/runtime";
import { Icon } from "@/shared/ui/icon";

interface PwaContextBannerProps {
  variant: "sidebar" | "mobile-home";
}

/**
 * 웹/PWA 환경에 따라 역할을 분리한 2단계 컨텍스트 배너 (ADR-0022).
 * - 일반 브라우저 탭: 앱 설치 배너만 노출 (원클릭 가능 시 즉시 설치 팝업, 그 외 /install 이동)
 * - 설치된 PWA(standalone): 알림 권한 미결정 상태에서만 [알림 켜기] 배너 노출
 */
export function PwaContextBanner({ variant }: PwaContextBannerProps) {
  const desktop = isDesktopRuntime();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const installState = usePwaInstallState();
  const [busy, setBusy] = useState(false);
  const [permissionRevision, setPermissionRevision] = useState(0);

  const shouldCheckPush =
    !desktop &&
    installState.standalone &&
    !installState.pushBannerDismissed &&
    isWebPushSupported();

  const prefsQuery = useMyPreferencesQuery();
  const notifyPrefs = extractNotifyPrefs(prefsQuery.data);

  const pushConfigQuery = useQuery({
    queryKey: coworkQueryKeys.pushConfig,
    queryFn: () => coworkApi.notifications.getPushConfig(),
    staleTime: 60_000,
    enabled: shouldCheckPush,
  });

  if (desktop) {
    return null;
  }

  // 1단계: 일반 브라우저 탭 → 앱 설치 배너 (이미 설치 감지 시 숨김)
  if (!installState.standalone) {
    if (
      installState.installed ||
      installState.installedInBrowser ||
      installState.installBannerDismissed
    ) {
      return null;
    }

    const handleInstallClick = async () => {
      if (installState.canNativePrompt) {
        setBusy(true);
        try {
          const outcome = await triggerNativeInstallPrompt();
          if (outcome === "accepted") {
            toast.show({
              title: "앱으로 설치했어요",
              description: "이제 홈 화면이나 앱 목록에서 바로 열 수 있어요.",
              color: "success",
            });
          } else if (outcome === "unavailable") {
            await navigate({ to: "/install" });
          }
        } finally {
          setBusy(false);
        }
        return;
      }
      await navigate({ to: "/install" });
    };

    if (variant === "mobile-home") {
      return (
        <div
          className="cowork-pwa-context-banner"
          data-variant="mobile-home"
          role="region"
          aria-label="앱 설치 안내"
        >
          <span className="cowork-pwa-context-banner-icon" aria-hidden="true">
            <Icon name="smartphone" variant="duotone" size={15} />
          </span>
          <span className="text-[12.5px] leading-4 font-medium text-normal truncate flex-1 min-w-0">
            앱으로 더 빠르게 쓰기
          </span>
          <Button
            variant="accent"
            color="brand"
            size="s"
            loading={busy}
            className="shrink-0"
            onClick={() => void handleInstallClick()}
          >
            {installState.canNativePrompt ? "바로 설치" : "설치"}
          </Button>
          <Button
            variant="plain"
            size="s"
            className="shrink-0"
            aria-label="설치 안내 닫기"
            onClick={dismissInstallBanner}
          >
            <Icon name="close" size={13} />
          </Button>
        </div>
      );
    }

    return (
      <div
        className="cowork-pwa-context-banner"
        data-variant={variant}
        role="region"
        aria-label="앱 설치 안내"
      >
        <div className="cowork-pwa-context-banner-head">
          <span className="cowork-pwa-context-banner-icon" aria-hidden="true">
            <Icon name="smartphone" variant="duotone" size={16} />
          </span>
          <div className="min-w-0 flex-1 flex flex-col">
            <span className="text-[12.5px] leading-4 font-semibold text-normal truncate">
              앱으로 설치하기
            </span>
            <span className="text-[11.5px] leading-4 text-quiet truncate">
              {installState.canNativePrompt
                ? "한 번 클릭으로 바로 설치해요"
                : "기기별 설치 안내 보기"}
            </span>
          </div>
          <Button
            variant="plain"
            size="s"
            aria-label="설치 안내 닫기"
            onClick={dismissInstallBanner}
          >
            <Icon name="close" size={13} />
          </Button>
        </div>

        <Button
          variant="outlined"
          size="s"
          loading={busy}
          className="w-full"
          onClick={() => void handleInstallClick()}
        >
          {installState.canNativePrompt ? "바로 설치" : "설치 방법 보기"}
        </Button>
      </div>
    );
  }

  // 2단계: 설치된 PWA(standalone) 전용 → [알림 켜기] 소프트 프롬프트
  // permissionRevision을 읽어 권한 변경 직후 즉시 리렌더링합니다.
  void permissionRevision;
  const permission = getBrowserNotificationPermission();
  const canShowPushPrompt =
    !installState.pushBannerDismissed &&
    isWebPushSupported() &&
    permission === "default" &&
    pushConfigQuery.data?.enabled === true &&
    notifyPrefs.pushEnabled !== false;

  if (!canShowPushPrompt) {
    return null;
  }

  const handleEnablePush = async () => {
    setBusy(true);
    try {
      const result = await subscribeCurrentBrowserPush();
      setPermissionRevision((n) => n + 1);
      await queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pushSubscriptions });
      if (result.ok) {
        toast.show({
          title: "이 기기 알림을 켰어요",
          description: "이제 멘션·DM·승인 요청을 바로 알려드려요.",
          color: "success",
        });
      } else if (result.reason !== "dismissed") {
        toast.show({ title: result.message, color: "warning" });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="cowork-pwa-context-banner"
      data-variant={variant}
      role="region"
      aria-label="푸시 알림 안내"
    >
      <div className="cowork-pwa-context-banner-head">
        <span className="cowork-pwa-context-banner-icon" aria-hidden="true">
          <Icon name="bell" variant="duotone" size={16} />
        </span>
        <div className="min-w-0 flex-1 flex flex-col">
          <span className="text-[12.5px] leading-4 font-semibold text-normal truncate">
            새 메시지 알림 받기
          </span>
          <span className="text-[11.5px] leading-4 text-quiet truncate">
            멘션·DM·승인 요청을 알려드려요
          </span>
        </div>
        <Button
          variant="plain"
          size="s"
          aria-label="알림 안내 닫기"
          onClick={dismissPushOnboardingBanner}
        >
          <Icon name="close" size={13} />
        </Button>
      </div>

      <Button
        variant="accent"
        color="brand"
        size="s"
        loading={busy}
        className="w-full"
        onClick={() => void handleEnablePush()}
      >
        알림 켜기
      </Button>
    </div>
  );
}
