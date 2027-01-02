/// <reference types="vite/client" />

import type { DesktopBridge } from "@fellow/desktop-contract";

declare global {
  interface Window {
    fellowDesktop?: DesktopBridge;
    /** 레거시 하위 호환 별칭 (ADR-0025) */
    coworkDesktop?: DesktopBridge;
  }
}
