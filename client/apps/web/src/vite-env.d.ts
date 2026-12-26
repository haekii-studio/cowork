/// <reference types="vite/client" />

import type { DesktopBridge } from "@cowork/desktop-contract";

declare global {
  interface Window {
    coworkDesktop?: DesktopBridge;
  }
}
