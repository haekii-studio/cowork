const GHOST_CLICK_WINDOW_MS = 450;
const GHOST_CLICK_RADIUS_PX = 28;

let installed = false;

function suppressNextGhostClick(x: number, y: number, originTarget: EventTarget | null): void {
  const startedAt = performance.now();

  const cleanup = () => {
    document.removeEventListener("click", onCaptureClick, true);
    window.clearTimeout(timer);
  };

  const onCaptureClick = (event: MouseEvent) => {
    if (performance.now() - startedAt > GHOST_CLICK_WINDOW_MS) {
      cleanup();
      return;
    }
    // 백드롭 자기 자신의 onClick으로 정상 닫히는 경우는 통과시키고, 닫힌 뒤 뒤 요소로 투과되는 click만 차단합니다.
    if (originTarget && event.target === originTarget) {
      return;
    }
    const dist = Math.hypot(event.clientX - x, event.clientY - y);
    if (dist <= GHOST_CLICK_RADIUS_PX) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      cleanup();
    }
  };

  const timer = window.setTimeout(cleanup, GHOST_CLICK_WINDOW_MS);
  document.addEventListener("click", onCaptureClick, true);
}

function isOutsideDialogBackdrop(target: EventTarget | null, x: number, y: number): boolean {
  if (!(target instanceof HTMLDialogElement) || !target.open) return false;
  const rect = target.getBoundingClientRect();
  return x < rect.left || x > rect.right || y < rect.top || y > rect.bottom;
}

function isSheetBackdropTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (
    target.classList.contains("fellow-phone-more-backdrop") ||
    target.classList.contains("fellow-ws-aside-backdrop")
  ) {
    return true;
  }
  if (target.hasAttribute("data-sheet") && target.hasAttribute("data-open")) {
    return true;
  }
  return false;
}

/**
 * 모바일 터치 환경에서 바텀 시트·모달·드로어의 바깥 막(backdrop)을 눌러 닫을 때
 * 닫힌 직후 같은 좌표에 발생하는 후속 click이 뒤 화면 요소에 투과(Click-Through)되는 현상을 차단합니다.
 */
export function installMobileBackdropGuard(): void {
  if (installed || typeof document === "undefined") return;
  installed = true;

  document.addEventListener(
    "pointerdown",
    (event: PointerEvent) => {
      if (event.pointerType === "mouse") return;
      if (
        isOutsideDialogBackdrop(event.target, event.clientX, event.clientY) ||
        isSheetBackdropTarget(event.target)
      ) {
        suppressNextGhostClick(event.clientX, event.clientY, event.target);
      }
    },
    true,
  );
}
