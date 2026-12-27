import type { LocalProviderKind } from "@cowork/desktop-contract";

const DEFAULT_BRAND_COLORS: Record<LocalProviderKind, string> = {
  claude: "#d97757",
  codex: "#10a37f",
  antigravity: "#4f8df9",
};

interface ProviderBrandIconProps {
  kind: LocalProviderKind;
  color?: string | null;
  size?: number;
  className?: string;
}

/**
 * 로컬 프로바이더 3종(Claude · Codex · Antigravity)의 경량 기하학 브랜드 SVG 마크.
 * 직접 `<svg>`를 반환해 Haekii UI `.hkui-tabs-tab > svg` 정렬 규칙을 그대로 따릅니다.
 */
export function ProviderBrandIcon({
  kind,
  color,
  size = 16,
  className,
}: ProviderBrandIconProps) {
  const fillColor = color || DEFAULT_BRAND_COLORS[kind];

  if (kind === "claude") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        className={className}
        style={{ color: fillColor }}
        aria-hidden="true"
      >
        <path
          d="M12 2.75V21.25M2.75 12H21.25M5.46 5.46L18.54 18.54M18.54 5.46L5.46 18.54"
          stroke="currentColor"
          strokeWidth="2.35"
          strokeLinecap="round"
        />
        <circle cx="12" cy="12" r="2.2" fill="currentColor" />
      </svg>
    );
  }

  if (kind === "codex") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        className={className}
        style={{ color: fillColor }}
        aria-hidden="true"
      >
        <path
          d="M12 3.2L19.6 7.6V16.4L12 20.8L4.4 16.4V7.6L12 3.2Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M12 8.2L15.3 10.1V13.9L12 15.8L8.7 13.9V10.1L12 8.2Z"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        <path
          d="M12 3.2V8.2M19.6 7.6L15.3 10.1M19.6 16.4L15.3 13.9M12 20.8V15.8M4.4 16.4L8.7 13.9M4.4 7.6L8.7 10.1"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      style={{ color: fillColor }}
      aria-hidden="true"
    >
      <path
        d="M5.2 17.4L10.95 4.8C11.35 3.92 12.65 3.92 13.05 4.8L18.8 17.4"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M8.3 13.6C9.5 12.65 10.75 12.2 12 12.2C13.25 12.2 14.5 12.65 15.7 13.6"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <circle cx="12" cy="18.6" r="1.95" fill="currentColor" />
    </svg>
  );
}
