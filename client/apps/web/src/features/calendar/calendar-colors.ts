import type { CalendarColorToken, CalendarScopeType } from "@/shared/api/types";

export interface CalendarColorPalette {
  token: CalendarColorToken;
  label: string;
  bar: string;
  bg: string;
  text: string;
  border: string;
  dot: string;
  badgeColor: "brand" | "info" | "warning" | "success" | "danger" | "neutral";
}

export const CALENDAR_COLOR_ORDER: readonly CalendarColorToken[] = [
  "primary",
  "info",
  "success",
  "warning",
  "danger",
  "neutral",
];

/**
 * Amie식 좌측 2px 컬러 바 + 파스텔 틴트 팔레트 (Haekii UI 시맨틱 토큰 전용, 순흑·하드코딩 금지).
 */
export const CALENDAR_COLORS: Readonly<Record<CalendarColorToken, CalendarColorPalette>> = {
  primary: {
    token: "primary",
    label: "잉크",
    bar: "var(--hkui-sys-color-brand-fill-loud)",
    bg: "var(--hkui-sys-color-brand-fill-quiet)",
    text: "var(--hkui-sys-color-brand-on-quiet)",
    border: "var(--hkui-sys-color-brand-border-quiet)",
    dot: "var(--hkui-sys-color-brand-fill-loud)",
    badgeColor: "brand",
  },
  info: {
    token: "info",
    label: "파랑",
    bar: "var(--hkui-sys-color-info-fill-loud)",
    bg: "var(--hkui-sys-color-info-fill-quiet)",
    text: "var(--hkui-sys-color-info-on-quiet)",
    border: "var(--hkui-sys-color-info-border-quiet)",
    dot: "var(--hkui-sys-color-info-fill-loud)",
    badgeColor: "info",
  },
  success: {
    token: "success",
    label: "초록",
    bar: "var(--hkui-sys-color-success-fill-loud)",
    bg: "var(--hkui-sys-color-success-fill-quiet)",
    text: "var(--hkui-sys-color-success-on-quiet)",
    border: "var(--hkui-sys-color-success-border-quiet)",
    dot: "var(--hkui-sys-color-success-fill-loud)",
    badgeColor: "success",
  },
  warning: {
    token: "warning",
    label: "주황",
    bar: "var(--hkui-sys-color-warning-fill-loud)",
    bg: "var(--hkui-sys-color-warning-fill-quiet)",
    text: "var(--hkui-sys-color-warning-on-quiet)",
    border: "var(--hkui-sys-color-warning-border-quiet)",
    dot: "var(--hkui-sys-color-warning-fill-loud)",
    badgeColor: "warning",
  },
  danger: {
    token: "danger",
    label: "빨강",
    bar: "var(--hkui-sys-color-danger-fill-loud)",
    bg: "var(--hkui-sys-color-danger-fill-quiet)",
    text: "var(--hkui-sys-color-danger-on-quiet)",
    border: "var(--hkui-sys-color-danger-border-quiet)",
    dot: "var(--hkui-sys-color-danger-fill-loud)",
    badgeColor: "danger",
  },
  neutral: {
    token: "neutral",
    label: "회색",
    bar: "var(--hkui-sys-color-text-quiet)",
    bg: "var(--hkui-sys-color-neutral-fill-quiet)",
    text: "var(--hkui-sys-color-neutral-on-quiet)",
    border: "var(--hkui-sys-color-neutral-border-quiet)",
    dot: "var(--hkui-sys-color-text-quiet)",
    badgeColor: "neutral",
  },
};

export const CALENDAR_SCOPE_LABELS: Readonly<Record<CalendarScopeType, string>> = {
  workspace: "워크스페이스",
  team: "팀",
  personal: "내 캘린더",
  external: "플러그인 연동",
  holiday: "공휴일",
};

export const CALENDAR_SCOPE_ORDER: readonly CalendarScopeType[] = [
  "workspace",
  "team",
  "personal",
  "external",
  "holiday",
];

export function resolveCalendarPalette(token: CalendarColorToken | null | undefined): CalendarColorPalette {
  if (token && token in CALENDAR_COLORS) {
    return CALENDAR_COLORS[token];
  }
  return CALENDAR_COLORS.primary;
}
