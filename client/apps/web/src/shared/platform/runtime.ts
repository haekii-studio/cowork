import type { DesktopBridge, DesktopCapabilities } from "@cowork/desktop-contract";

export const WEB_DEFAULT_CAPABILITIES: DesktopCapabilities = {
  multiHost: false,
  localProviders: false,
  customWindowChrome: false,
  secureStorage: false,
  autoUpdate: false,
};

export function getDesktopBridge(): DesktopBridge | null {
  if (typeof window === "undefined") return null;
  return window.coworkDesktop ?? null;
}

export function isDesktopRuntime(): boolean {
  return getDesktopBridge() !== null;
}

export function getPlatformCapabilities(): DesktopCapabilities {
  return getDesktopBridge()?.capabilities ?? WEB_DEFAULT_CAPABILITIES;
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
