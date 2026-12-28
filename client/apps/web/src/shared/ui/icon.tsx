import type { CSSProperties } from "react";
import type { IconSlot } from "@haekii-studio/ui/core/icons";
import type { IconName, IconVariant } from "@/shared/config/icons";
import { SOLAR_ICONS } from "./solar-icons.gen";

export type { IconName, IconVariant };

export interface IconProps {
  name: IconName;
  variant?: IconVariant;
  size?: number | string;
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * Cowork 앱 공통 Solar 아이콘 컴포넌트.
 * 빌드 시 추출된 인라인 SVG를 사용해 외부 요청 없이 라이트·다크·테마 색(`currentColor`)을 그대로 따릅니다.
 */
export function Icon({
  name,
  variant = "linear",
  size = "1em",
  label,
  className,
  style,
}: IconProps) {
  const iconSet = SOLAR_ICONS[name];
  // 앱 전역 규칙: 세로 더보기(⋮)는 항상 속이 채워진 solid 점 3개로 통일합니다.
  const effectiveVariant: IconVariant = name === "menu-dots-vertical" ? "solid" : variant;
  const data =
    effectiveVariant === "solid" ? (iconSet.solid ?? iconSet.duotone) : iconSet[effectiveVariant];
  const dim = typeof size === "number" ? `${size}px` : size;

  return (
    <svg
      viewBox={data.viewBox}
      width={dim}
      height={dim}
      fill="none"
      className={className}
      style={{ flexShrink: 0, display: "inline-block", verticalAlign: "middle", ...style }}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      dangerouslySetInnerHTML={{ __html: data.body }}
    />
  );
}

const CORE_SLOT_MAP: Readonly<Record<IconSlot, IconName>> = {
  calendar: "calendar",
  clock: "clock",
  close: "close",
  check: "check",
  "chevron-down": "chevron-down",
  "chevron-left": "chevron-left",
  "chevron-right": "chevron-right",
  info: "info",
  success: "success",
  warning: "warning",
  danger: "danger",
};

/**
 * `@haekii-studio/ui/core/icons`의 `configureIcons()`에 전달할 Solar 기반 11종 코어 아이콘 맵.
 */
export function solarCoreIcons(variant: IconVariant = "duotone"): Record<IconSlot, string> {
  const result = {} as Record<IconSlot, string>;
  for (const [slot, iconName] of Object.entries(CORE_SLOT_MAP) as Array<[IconSlot, IconName]>) {
    const iconSet = SOLAR_ICONS[iconName];
    const effectiveVariant: IconVariant = iconName === "menu-dots-vertical" ? "solid" : variant;
    const { viewBox, body } =
      effectiveVariant === "solid" ? (iconSet.solid ?? iconSet.duotone) : iconSet[effectiveVariant];
    result[slot] =
      `<svg viewBox="${viewBox}" width="1em" height="1em" fill="none" aria-hidden="true">${body}</svg>`;
  }
  return result;
}
