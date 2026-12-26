/**
 * 데스크탑 앱 화면 배율(확대·축소·원래 크기) 단축키 판별 및 다음 레벨 계산 순수 로직.
 * Electron 런타임 의존성 없이 단위 테스트가 가능하도록 구조적 입력 타입을 사용한다.
 */
export interface ZoomShortcutInput {
  type: string;
  key: string;
  code: string;
  control: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
}

export type ZoomShortcutAction = "in" | "out" | "reset";

export const ZOOM_LEVEL_MIN = -4;
export const ZOOM_LEVEL_MAX = 4;
export const ZOOM_LEVEL_STEP = 0.5;

/**
 * before-input-event 입력에서 배율 조정 동작을 판별한다.
 * Windows/Linux는 Ctrl 조합(AltGr 오작동 방지를 위해 Alt 제외),
 * macOS는 Cmd(meta) 조합만 허용하며, 한글 IME 조합 상태에서도 물리 key code를 기준으로 동작한다.
 */
export function resolveZoomShortcutAction(
  input: ZoomShortcutInput,
  platform: NodeJS.Platform = process.platform,
): ZoomShortcutAction | null {
  if (input.type !== "keyDown") {
    return null;
  }

  const hasModifier =
    platform === "darwin"
      ? input.meta && !input.control && !input.alt
      : input.control && !input.meta && !input.alt;

  if (!hasModifier) {
    return null;
  }

  if (
    input.key === "+" ||
    input.key === "=" ||
    input.code === "Equal" ||
    input.code === "NumpadAdd"
  ) {
    return "in";
  }

  if (
    input.key === "-" ||
    input.key === "_" ||
    input.code === "Minus" ||
    input.code === "NumpadSubtract"
  ) {
    return "out";
  }

  if (
    !input.shift &&
    (input.key === "0" || input.code === "Digit0" || input.code === "Numpad0")
  ) {
    return "reset";
  }

  return null;
}

/**
 * 현재 배율 레벨과 동작으로 다음 배율 레벨을 계산한다.
 * 0.5 단위로 스냅하고 [-4, 4] 범위로 클램프하며 -0을 0으로 정규화한다.
 */
export function computeNextZoomLevel(
  currentLevel: number,
  action: ZoomShortcutAction,
): number {
  if (action === "reset") {
    return 0;
  }

  const delta = action === "in" ? ZOOM_LEVEL_STEP : -ZOOM_LEVEL_STEP;
  const snapped = Math.round((currentLevel + delta) * 2) / 2;
  const clamped = Math.min(ZOOM_LEVEL_MAX, Math.max(ZOOM_LEVEL_MIN, snapped));
  return clamped === 0 ? 0 : clamped;
}
