export type CalendarScopeType = "workspace" | "team" | "personal" | "external";
export type CalendarLayerScopeType = CalendarScopeType | "holiday";
export type CalendarColorToken = "primary" | "info" | "warning" | "success" | "danger" | "neutral";
export type CalendarVisibility = "default" | "public" | "private";

export const CALENDAR_COLOR_TOKENS: readonly CalendarColorToken[] = [
  "primary",
  "info",
  "warning",
  "success",
  "danger",
  "neutral",
];

export const DEFAULT_CALENDAR_TIMEZONE = "Asia/Seoul";
export const KR_HOLIDAYS_LAYER_KEY = "builtin:kr-holidays";
