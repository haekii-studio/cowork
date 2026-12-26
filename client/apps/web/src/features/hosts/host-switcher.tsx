import { Link, useNavigate } from "@tanstack/react-router";
import { useToast } from "@haekii-studio/ui-react";
import { getPlatformCapabilities } from "@/shared/platform/runtime";
import { Icon } from "@/shared/ui/icon";
import { switchActiveHost, useHostCatalogState } from "./host-catalog-store";

interface HostSwitcherMenuSectionProps {
  onClose: () => void;
}

function hostHostname(serverUrl: string): string {
  try {
    return new URL(serverUrl).host;
  } catch {
    return serverUrl;
  }
}

/**
 * 워크스페이스 상단 메뉴 내부에 표시되는 데스크톱 전용 다중 호스트 스위처 섹션입니다.
 * 비활성 호스트의 미읽음 알림 배지·인증 만료·hostId 불일치 경고를 함께 노출합니다.
 */
export function HostSwitcherMenuSection({ onClose }: HostSwitcherMenuSectionProps) {
  const capabilities = getPlatformCapabilities();
  const { catalog, backgroundState, hostMismatch, switchingConnectionId } =
    useHostCatalogState();
  const navigate = useNavigate();
  const toast = useToast();

  if (!capabilities.multiHost) return null;

  const profiles = Object.values(catalog.profiles);

  const handleSelect = async (connectionId: string) => {
    if (connectionId === catalog.activeConnectionId && !hostMismatch) {
      onClose();
      return;
    }
    const result = await switchActiveHost(connectionId);
    onClose();
    if (!result.ok) {
      toast.show({
        title: "호스트 전환을 차단했어요",
        description: result.errorMessage,
        color: "danger",
      });
      if (result.reason === "HOST_MISMATCH") {
        await navigate({ to: "/connect" });
      }
      return;
    }
    if (result.hasCredential) {
      await navigate({ to: "/messages" });
    } else {
      await navigate({ to: "/login" });
    }
  };

  return (
    <div className="flex flex-col">
      <div className="px-2.5 pt-1.5 pb-1 text-[10.5px] font-semibold tracking-[0.02em] text-quiet">
        연결된 서버
      </div>

      <div className="flex flex-col gap-0.5 max-h-[180px] overflow-y-auto">
        {profiles.map((profile) => {
          const isActive = profile.connectionId === catalog.activeConnectionId;
          const bg = backgroundState[profile.connectionId];
          const isMismatch =
            bg?.state === "host_mismatch" ||
            hostMismatch?.connectionId === profile.connectionId;
          const isUnauthorized =
            bg?.state === "unauthorized" ||
            !catalog.credentials[profile.connectionId]?.accessToken;
          const unread = !isActive ? (bg?.unreadNotifications ?? 0) : 0;
          const busy = switchingConnectionId === profile.connectionId;

          return (
            <button
              key={profile.connectionId}
              type="button"
              className="cowork-menu-item justify-between gap-2"
              role="menuitem"
              disabled={busy}
              onClick={() => void handleSelect(profile.connectionId)}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{
                    backgroundColor: profile.accentColor || "var(--hkui-sys-color-brand-default)",
                  }}
                  aria-hidden="true"
                />
                <span className="flex flex-col min-w-0 text-left">
                  <span className="text-[12.5px] font-medium text-normal truncate">
                    {profile.label}
                  </span>
                  <span className="font-mono text-[10.5px] text-quiet truncate">
                    {hostHostname(profile.serverUrl)}
                  </span>
                </span>
              </span>

              <span className="inline-flex items-center gap-1 shrink-0">
                {isMismatch ? (
                  <Icon name="warning" size={14} className="text-danger" label="호스트 불일치" />
                ) : isUnauthorized && !isActive ? (
                  <Icon name="lock" size={13} className="text-quiet" label="로그인 필요" />
                ) : unread > 0 ? (
                  <span className="min-w-[18px] h-[16px] px-1 rounded-full bg-brand text-brand-on-loud text-[10px] font-medium inline-flex items-center justify-center tabular-nums">
                    {unread > 99 ? "99+" : unread}
                  </span>
                ) : isActive ? (
                  <Icon name="check" size={14} className="text-normal" />
                ) : null}
              </span>
            </button>
          );
        })}
      </div>

      <Link
        to="/connect"
        className="cowork-menu-item mt-0.5"
        role="menuitem"
        onClick={onClose}
      >
        <Icon name="server" size={15} className="text-quiet" />
        <span>서버 추가 · 관리</span>
      </Link>

      <div className="h-px bg-[var(--hkui-sys-color-surface-border)] my-1 mx-1.5" />
    </div>
  );
}
