import { useSyncExternalStore } from "react";

const WIDE_DESKTOP_MEDIA_QUERY = "(min-width: 1280px)";

function subscribeWideDesktop(callback: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mql = window.matchMedia(WIDE_DESKTOP_MEDIA_QUERY);
  mql.addEventListener("change", callback);
  return () => mql.removeEventListener("change", callback);
}

function getIsWideDesktopSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true;
  }
  return window.matchMedia(WIDE_DESKTOP_MEDIA_QUERY).matches;
}

/** 와이드 데스크톱(>= 1280px) 여부를 반응형으로 구독한다. SSR 안전. */
export function useIsWideDesktop(): boolean {
  return useSyncExternalStore(subscribeWideDesktop, getIsWideDesktopSnapshot, () => true);
}
