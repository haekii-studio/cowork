/// <reference types="vite/client" />

import type { DesktopBridge } from "@coop/desktop-contract";

declare global {
  interface Window {
    coopDesktop?: DesktopBridge;
  }
}
