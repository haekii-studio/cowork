import { iconBody, type IconName, type IconVariant } from "@haekii-studio/ui/assets/icons";

export type { IconName, IconVariant };

export interface HkIconProps {
  name: IconName;
  variant?: IconVariant;
  size?: number;
  strokeWidth?: number;
  label?: string;
  className?: string;
}

/**
 * `@haekii-studio/ui/assets/icons` 80종 Soft Squircle 아이콘용 React 래퍼.
 * 외부 아이콘 라이브러리를 추가하지 않고 `linear` · `duotone` · `solid` 변형을 그대로 렌더링합니다.
 */
export function HkIcon({
  name,
  variant = "linear",
  size = 16,
  strokeWidth = 1.5,
  label,
  className,
}: HkIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      dangerouslySetInnerHTML={{ __html: iconBody(name, variant) }}
    />
  );
}
