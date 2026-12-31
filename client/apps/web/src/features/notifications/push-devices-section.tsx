import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge, Button, Callout, Spinner, useToast } from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import type { PushProvider, PushSubscriptionStatus, PushSubscriptionView } from "@/shared/api/types";
import { formatRelativeDate } from "@/shared/lib/format-date";
import {
  getBrowserNotificationPermission,
  isSecureWebContext,
  isWebPushSupported,
} from "@/shared/platform/notification-adapter";
import { getPwaDeviceKind, isIosBrowserTab } from "@/shared/platform/pwa-install-store";
import { isStandaloneMode } from "@/shared/platform/pwa-shell";
import { isDesktopRuntime } from "@/shared/platform/runtime";
import { Icon } from "@/shared/ui/icon";
import {
  refreshLocalPushEndpointCache,
  resolveLocalPushDeviceStatus,
  subscribeCurrentBrowserPush,
  unsubscribeCurrentBrowserPush,
  type LocalPushDeviceStatus,
} from "./push-subscription-manager";

interface PushDevicesSectionProps {
  pushEnabled: boolean;
}

const STATUS_META: Record<
  LocalPushDeviceStatus,
  {
    label: string;
    color: "success" | "warning" | "danger" | "brand" | "neutral";
    description: string;
  }
> = {
  active: {
    label: "정상 연결됨",
    color: "success",
    description: "브라우저가 닫혀 있어도 멘션·DM·승인 요청을 이 기기로 받아요.",
  },
  expired: {
    label: "구독 만료 — 재연결 필요",
    color: "warning",
    description: "브라우저 푸시 구독이 만료되었어요. 다시 연결하면 바로 복구돼요.",
  },
  needs_permission: {
    label: "브라우저 권한 필요",
    color: "brand",
    description: "아래 버튼을 눌러 알림 권한을 허용하면 웹 푸시가 켜져요.",
  },
  unsubscribed: {
    label: "연결되지 않음",
    color: "neutral",
    description: "권한은 허용되어 있지만 아직 이 기기 구독이 등록되지 않았어요.",
  },
  denied: {
    label: "브라우저에서 차단됨",
    color: "danger",
    description:
      "브라우저 주소창 왼쪽의 사이트 설정에서 알림 권한을 '허용'으로 바꾼 뒤 새로고침해 주세요.",
  },
  server_disabled: {
    label: "서버 푸시 비활성",
    color: "neutral",
    description: "관리자 서버에서 웹 푸시(VAPID) 설정이 아직 꺼져 있어요.",
  },
  insecure_context: {
    label: "HTTPS 연결 필요",
    color: "warning",
    description:
      "현재 HTTP 주소로 접속 중이에요. 브라우저 보안 정책상 웹 푸시는 HTTPS(또는 localhost)에서만 사용할 수 있어요.",
  },
  ios_install_required: {
    label: "앱 설치 필요",
    color: "brand",
    description:
      "아이폰·아이패드에서는 홈 화면에 앱으로 설치한 뒤 열어야 푸시 알림을 받을 수 있어요.",
  },
  unsupported: {
    label: "웹 푸시 제한 환경",
    color: "neutral",
    description:
      "현재 열린 인앱 브라우저나 환경에서는 웹 푸시 API를 쓸 수 없어요. 기본 브라우저(Chrome · Edge · Safari) 또는 설치된 앱에서 열어 주세요.",
  },
};

function getDeniedPushRecoveryMessage(): string {
  const deviceKind = getPwaDeviceKind();
  if (deviceKind === "ios") {
    return "아이폰·아이패드의 '설정 → 알림'에서 이 앱의 알림 허용을 켠 뒤 다시 열어 주세요.";
  }
  if (deviceKind === "android" && isStandaloneMode()) {
    return "홈 화면 앱 아이콘을 길게 눌러 '앱 정보 → 알림'을 허용하거나, Chrome 사이트 설정에서 알림을 허용해 주세요.";
  }
  if (deviceKind === "android") {
    return "브라우저 주소창 왼쪽 설정 아이콘 → 권한에서 알림을 허용한 뒤 새로고침해 주세요.";
  }
  return "브라우저 주소창 왼쪽의 사이트 설정 아이콘에서 알림 권한을 '허용'으로 바꾼 뒤 새로고침해 주세요.";
}

function getSubscriptionBadge(status: PushSubscriptionStatus): {
  label: string;
  color: "success" | "warning" | "neutral";
} {
  switch (status) {
    case "active":
      return { label: "연결됨", color: "success" };
    case "expired":
      return { label: "만료됨", color: "warning" };
    case "revoked":
      return { label: "해제됨", color: "neutral" };
  }
}

function getProviderLabel(provider: PushProvider): string {
  switch (provider) {
    case "web_push":
      return "웹 푸시";
    case "fcm":
      return "Android";
    case "apns":
      return "iOS";
  }
}

function getDeviceIcon(item: PushSubscriptionView): "laptop" | "smartphone" {
  const label = item.deviceLabel.toLowerCase();
  if (
    item.provider === "fcm" ||
    item.provider === "apns" ||
    label.includes("android") ||
    label.includes("ios") ||
    label.includes("iphone") ||
    label.includes("ipad")
  ) {
    return "smartphone";
  }
  return "laptop";
}

/**
 * 개인 알림 설정 화면의 "이 기기 푸시 · 브라우저 알림" 섹션입니다.
 * - Electron 런타임: 데스크톱 OS 알림으로 동작 중임을 안내합니다.
 * - 웹/PWA 런타임: 권한/구독 상태 표시, 사용자 제스처 연결/해제/테스트, 기기 목록 관리를 제공합니다.
 */
export function PushDevicesSection({ pushEnabled }: PushDevicesSectionProps) {
  const desktop = isDesktopRuntime();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(() =>
    getBrowserNotificationPermission(),
  );
  const [localEndpoint, setLocalEndpoint] = useState<string | null>(null);
  const [subscribing, setSubscribing] = useState(false);
  const [unsubscribing, setUnsubscribing] = useState(false);

  const supported = isWebPushSupported();

  const refreshLocalState = useCallback(async () => {
    setPermission(getBrowserNotificationPermission());
    const endpoint = await refreshLocalPushEndpointCache();
    setLocalEndpoint(endpoint);
  }, []);

  useEffect(() => {
    if (desktop) return;
    let cancelled = false;
    void refreshLocalPushEndpointCache().then((endpoint) => {
      if (cancelled) return;
      setPermission(getBrowserNotificationPermission());
      setLocalEndpoint(endpoint);
    });
    return () => {
      cancelled = true;
    };
  }, [desktop]);

  const configQuery = useQuery({
    queryKey: coworkQueryKeys.pushConfig,
    queryFn: () => coworkApi.notifications.getPushConfig(),
    staleTime: 60_000,
    enabled: !desktop,
  });

  const subscriptionsQuery = useQuery({
    queryKey: coworkQueryKeys.pushSubscriptions,
    queryFn: () => coworkApi.notifications.listPushSubscriptions(),
    staleTime: 15_000,
    enabled: !desktop,
  });

  const testPushMutation = useMutation({
    mutationFn: (subscriptionId?: string) =>
      coworkApi.notifications.sendTestPush(subscriptionId ? { subscriptionId } : undefined),
    onSuccess: (result) => {
      if (result.delivered > 0) {
        toast.show({
          title: "테스트 알림을 보냈어요.",
          description: `${result.delivered}개 기기로 전달했어요.`,
          color: "success",
        });
      } else if (result.expired > 0) {
        toast.show({
          title: "구독이 만료된 기기가 있어요.",
          description: "다시 연결 버튼으로 이 기기 구독을 갱신해 주세요.",
          color: "warning",
        });
        void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pushSubscriptions });
      } else {
        toast.show({
          title: "전달할 활성 기기가 없어요.",
          description: "먼저 이 기기에서 브라우저 알림을 켜 주세요.",
          color: "neutral",
        });
      }
    },
    onError: () => {
      toast.show({
        title: "테스트 알림을 보내지 못했어요.",
        color: "danger",
      });
    },
  });

  const deleteDeviceMutation = useMutation({
    mutationFn: (id: string) => coworkApi.notifications.deletePushSubscription(id),
    onSuccess: async () => {
      toast.show({ title: "기기 푸시 등록을 해제했어요.", color: "neutral" });
      await queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pushSubscriptions });
      await refreshLocalState();
    },
    onError: () => {
      toast.show({ title: "기기를 해제하지 못했어요.", color: "danger" });
    },
  });

  if (desktop) {
    return (
      <section aria-label="이 기기 알림" className="flex flex-col gap-3">
        <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
          이 기기 알림
        </h2>
        <Callout color="info" icon={<Icon name="laptop" variant="duotone" size={18} />}>
          <div className="flex flex-col gap-0.5">
            <span className="text-[13.5px] font-medium text-normal">
              데스크톱 OS 알림 · 시스템 트레이로 동작 중이에요
            </span>
            <span className="text-[12.5px] text-quiet">
              창을 닫아도 시스템 트레이에 상주해 알림을 계속 받아요. 앱을 완전히 끝내려면 트레이 아이콘 우클릭에서 &lsquo;Cowork 종료&rsquo;를 선택하세요.
            </span>
          </div>
        </Callout>
      </section>
    );
  }

  const subscriptions = subscriptionsQuery.data?.items ?? [];
  const visibleSubscriptions = subscriptions.filter((item) => item.status !== "revoked");
  const { status, matchedSubscription } = resolveLocalPushDeviceStatus({
    supported,
    permission,
    secureContext: isSecureWebContext(),
    iosInstallRequired: isIosBrowserTab(),
    config: configQuery.data,
    subscriptions,
    localEndpoint,
  });
  const meta = STATUS_META[status];
  const canConnect =
    supported &&
    permission !== "denied" &&
    (!configQuery.data || configQuery.data.enabled) &&
    status !== "active" &&
    status !== "ios_install_required";
  const canReconnect = status === "expired" || status === "unsubscribed";

  const handleConnect = async () => {
    setSubscribing(true);
    try {
      const result = await subscribeCurrentBrowserPush();
      await refreshLocalState();
      await queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pushSubscriptions });
      if (result.ok) {
        toast.show({ title: "이 기기 웹 푸시를 연결했어요.", color: "success" });
      } else if (result.reason === "denied" || result.reason === "unsupported") {
        // 차단·미지원 상태는 화면 안내 문구로 명확히 표시합니다.
      } else if (result.reason !== "dismissed") {
        toast.show({ title: result.message, color: "warning" });
      }
    } finally {
      setSubscribing(false);
    }
  };

  const handleDisconnect = async () => {
    setUnsubscribing(true);
    try {
      await unsubscribeCurrentBrowserPush();
      await refreshLocalState();
      await queryClient.invalidateQueries({ queryKey: coworkQueryKeys.pushSubscriptions });
      toast.show({ title: "이 기기 웹 푸시를 해제했어요.", color: "neutral" });
    } finally {
      setUnsubscribing(false);
    }
  };

  return (
    <section
      aria-label="이 기기 푸시 · 브라우저 알림"
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[12px] leading-4 font-semibold tracking-[0.02em] text-quiet">
            이 기기 푸시 · 브라우저 알림
          </h2>
          <Badge color={meta.color} size="s" variant="filled-outlined">
            {meta.label}
          </Badge>
        </div>
        <p className="text-[12.5px] text-quiet">{meta.description}</p>
      </div>

      {!pushEnabled ? (
        <Callout color="warning" icon={<Icon name="warning" variant="duotone" size={18} />}>
          <span className="text-[12.5px] text-normal">
            위의 &ldquo;데스크톱 · 모바일 푸시 알림&rdquo; 스위치가 꺼져 있어요. 스위치를 켜고 저장해야 푸시 알림이 발송돼요.
          </span>
        </Callout>
      ) : null}

      {status === "denied" ? (
        <Callout color="danger" icon={<Icon name="info" variant="duotone" size={18} />}>
          <span className="text-[12.5px] text-normal">
            {getDeniedPushRecoveryMessage()}
          </span>
        </Callout>
      ) : null}

      {status === "ios_install_required" ? (
        <Callout color="info" icon={<Icon name="smartphone" variant="duotone" size={18} />}>
          <span className="text-[12.5px] text-normal">
            Safari 공유 버튼 → &lsquo;홈 화면에 추가&rsquo;로 설치한 뒤 홈 화면 아이콘으로 열면 웹 푸시 알림을 켤 수 있어요.
          </span>
        </Callout>
      ) : null}

      {status === "insecure_context" ? (
        <Callout color="warning" icon={<Icon name="shield-lock" variant="duotone" size={18} />}>
          <span className="text-[12.5px] text-normal break-keep">
            HTTPS 보안 주소(예: 배포 도메인)나 localhost에서 접속하면 Chrome에서도 바로 웹 푸시 알림을 켤 수 있어요.
          </span>
        </Callout>
      ) : null}

      {status === "unsupported" ? (
        <Callout color="neutral" icon={<Icon name="info" variant="duotone" size={18} />}>
          <span className="text-[12.5px] text-normal break-keep">
            현재 환경에서는 웹 푸시 API가 비활성화되어 있어요. 기본 브라우저 또는 홈 화면에 설치한 앱에서 이용해 주세요.
          </span>
        </Callout>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {status === "ios_install_required" ? (
          <Button
            color="brand"
            variant="accent"
            size="s"
            render={<Link to="/install" />}
            start={<Icon name="smartphone" size={15} />}
          >
            설치 방법 보기
          </Button>
        ) : null}

        {canConnect ? (
          <Button
            color="brand"
            variant="accent"
            size="s"
            loading={subscribing}
            start={<Icon name={canReconnect ? "refresh" : "bell"} size={15} />}
            onClick={() => void handleConnect()}
          >
            {canReconnect ? "다시 연결" : "브라우저 알림 켜기"}
          </Button>
        ) : null}

        {status === "active" ? (
          <>
            <Button
              variant="outlined"
              size="s"
              loading={testPushMutation.isPending}
              start={<Icon name="send" size={15} />}
              onClick={() => testPushMutation.mutate(matchedSubscription?.id)}
            >
              테스트 알림 보내기
            </Button>
            <Button
              variant="outlined"
              size="s"
              loading={unsubscribing}
              onClick={() => void handleDisconnect()}
            >
              이 기기 해제
            </Button>
          </>
        ) : null}

        {status === "expired" || status === "unsubscribed" ? (
          <Button
            variant="outlined"
            size="s"
            loading={unsubscribing}
            onClick={() => void handleDisconnect()}
          >
            이 기기 해제
          </Button>
        ) : null}
      </div>

      {/* 등록된 기기 목록 */}
      <div className="flex flex-col gap-2 pt-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12.5px] font-medium text-normal">등록된 푸시 기기</span>
          {subscriptionsQuery.isFetching ? <Spinner size="s" label="기기 목록 확인 중" /> : null}
        </div>

        {visibleSubscriptions.length === 0 ? (
          <div className="rounded-field border border-surface bg-surface-lowered px-4 py-3 text-[12.5px] text-quiet">
            아직 등록된 푸시 기기가 없어요.
          </div>
        ) : (
          <div className="rounded-field border border-surface divide-y divide-surface bg-surface">
            {visibleSubscriptions.map((item) => {
              const isCurrent = Boolean(localEndpoint && item.endpoint === localEndpoint);
              const badge = getSubscriptionBadge(item.status);
              const lastTime = item.lastPushedAt ?? item.lastSeenAt;
              return (
                <div
                  key={item.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 min-w-0"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-8 h-8 rounded-selector bg-surface-lowered text-quiet flex items-center justify-center shrink-0">
                      <Icon name={getDeviceIcon(item)} size={16} />
                    </span>
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="text-[13px] font-medium text-normal truncate">
                          {item.deviceLabel || getProviderLabel(item.provider)}
                        </span>
                        {isCurrent ? (
                          <Badge color="brand" size="s" variant="filled-outlined">
                            현재 기기
                          </Badge>
                        ) : null}
                        <Badge color={badge.color} size="s" variant="filled-outlined">
                          {badge.label}
                        </Badge>
                      </div>
                      <span className="text-[11.5px] text-quiet truncate">
                        {getProviderLabel(item.provider)} · 최근 활동 {formatRelativeDate(lastTime)}
                      </span>
                    </div>
                  </div>
                  <Button
                    variant="plain"
                    size="s"
                    aria-label={`${item.deviceLabel || "기기"} 푸시 해제`}
                    loading={
                      deleteDeviceMutation.isPending &&
                      deleteDeviceMutation.variables === item.id
                    }
                    onClick={() => {
                      if (isCurrent) {
                        void handleDisconnect();
                      } else {
                        deleteDeviceMutation.mutate(item.id);
                      }
                    }}
                  >
                    <Icon name="trash" size={15} />
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
