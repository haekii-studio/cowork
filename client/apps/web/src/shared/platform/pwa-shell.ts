import { isDesktopRuntime } from "@/shared/platform/runtime";

const KEYBOARD_HEIGHT_THRESHOLD_PX = 120;
const PINCH_ZOOM_SCALE_THRESHOLD = 1.05;
const STANDALONE_MEDIA_QUERY = "(display-mode: standalone)";

/**
 * 현재 웹 앱이 홈 화면/데스크톱에 설치된 스탠드얼론 창으로 실행 중인지 판별합니다.
 */
export function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const mediaStandalone =
    typeof window.matchMedia === "function" &&
    window.matchMedia(STANDALONE_MEDIA_QUERY).matches;
  const iosStandalone = Boolean(
    (navigator as Navigator & { standalone?: boolean }).standalone,
  );
  return mediaStandalone || iosStandalone;
}

/**
 * 웹/PWA 런타임에서 스탠드얼론 실행 속성과 모바일 가상 키보드 CSS 변수를 동기화합니다.
 * - `html[data-fellow-standalone="true"]`: UI 크롬 터치 선택 억제 및 PWA 전용 UX 분기 기준
 * - `--fellow-vvh`, `--fellow-keyboard-inset`, `data-fellow-keyboard="open"`: iOS/Android 키보드 대응
 */
export function initPwaShellRuntime(): () => void {
  if (typeof window === "undefined" || isDesktopRuntime()) {
    return () => {};
  }

  const root = document.documentElement;
  const mediaQuery =
    typeof window.matchMedia === "function"
      ? window.matchMedia(STANDALONE_MEDIA_QUERY)
      : null;

  const syncStandaloneAttr = () => {
    if (isStandaloneMode()) {
      root.setAttribute("data-fellow-standalone", "true");
    } else {
      root.removeAttribute("data-fellow-standalone");
    }
  };

  syncStandaloneAttr();
  mediaQuery?.addEventListener("change", syncStandaloneAttr);

  const vv = window.visualViewport;
  const syncViewport = () => {
    if (!vv) return;
    // 핀치 줌 중에는 레이아웃 높이가 줄어 키보드가 열린 것으로 오판하지 않도록 무시합니다.
    if (vv.scale > PINCH_ZOOM_SCALE_THRESHOLD) {
      root.removeAttribute("data-fellow-keyboard");
      root.style.removeProperty("--fellow-vvh");
      root.style.setProperty("--fellow-keyboard-inset", "0px");
      return;
    }
    const keyboardDelta = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    if (keyboardDelta > KEYBOARD_HEIGHT_THRESHOLD_PX) {
      root.setAttribute("data-fellow-keyboard", "open");
      root.style.setProperty("--fellow-vvh", `${Math.round(vv.height)}px`);
      root.style.setProperty("--fellow-keyboard-inset", `${Math.round(keyboardDelta)}px`);
    } else {
      root.removeAttribute("data-fellow-keyboard");
      root.style.removeProperty("--fellow-vvh");
      root.style.setProperty("--fellow-keyboard-inset", "0px");
    }
  };

  const handleExternalLinkClick = (event: MouseEvent) => {
    if (!isStandaloneMode() || event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!anchor || anchor.hasAttribute("download")) return;
    const targetAttr = anchor.getAttribute("target");
    if (targetAttr && targetAttr !== "_self") return;
    let parsed: URL;
    try {
      parsed = new URL(anchor.href, window.location.href);
    } catch {
      return;
    }
    if (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.origin !== window.location.origin
    ) {
      event.preventDefault();
      window.open(parsed.toString(), "_blank", "noopener,noreferrer");
    }
  };

  if (vv) {
    syncViewport();
    vv.addEventListener("resize", syncViewport);
    vv.addEventListener("scroll", syncViewport);
  }
  window.addEventListener("orientationchange", syncViewport);
  document.addEventListener("click", handleExternalLinkClick);

  return () => {
    mediaQuery?.removeEventListener("change", syncStandaloneAttr);
    if (vv) {
      vv.removeEventListener("resize", syncViewport);
      vv.removeEventListener("scroll", syncViewport);
    }
    window.removeEventListener("orientationchange", syncViewport);
    document.removeEventListener("click", handleExternalLinkClick);
  };
}
