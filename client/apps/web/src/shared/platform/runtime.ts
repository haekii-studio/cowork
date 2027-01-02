import type { DesktopBridge, DesktopCapabilities } from "@fellow/desktop-contract";

export const WEB_DEFAULT_CAPABILITIES: DesktopCapabilities = {
  multiHost: false,
  localProviders: false,
  customWindowChrome: false,
  secureStorage: false,
  autoUpdate: false,
};

export function getDesktopBridge(): DesktopBridge | null {
  if (typeof window === "undefined") return null;
  return window.fellowDesktop ?? window.coworkDesktop ?? null;
}

export function isDesktopRuntime(): boolean {
  return getDesktopBridge() !== null;
}

// 로컬 프로바이더 UX/IA 재설계 전까지 UI를 비노출합니다.
// 재활성화할 때 이 플래그와 desktop/src/main/main.ts의 LOCAL_PROVIDERS_ENABLED만 true로 전환하세요.
export const LOCAL_PROVIDERS_UI_ENABLED = false;

export function getPlatformCapabilities(): DesktopCapabilities {
  return getDesktopBridge()?.capabilities ?? WEB_DEFAULT_CAPABILITIES;
}

export function isLocalProvidersUiEnabled(): boolean {
  return LOCAL_PROVIDERS_UI_ENABLED && isDesktopRuntime() && getPlatformCapabilities().localProviders;
}

export async function openExternalUrl(url: string): Promise<void> {
  const bridge = getDesktopBridge();
  if (bridge) {
    await bridge.openExternal(url);
    return;
  }
  if (typeof window !== "undefined") {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}
