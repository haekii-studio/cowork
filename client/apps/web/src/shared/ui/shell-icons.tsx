interface ShellIconProps {
  size?: number;
  className?: string;
}

interface CoworkBrandMarkProps {
  size?: number | "full";
  className?: string;
}

/**
 * 기본 Cowork 브랜드 로고 마크 (시안 C 2×2 모듈러 허브 심볼).
 * 커스텀 로고가 없을 때 40px 통합 바, 설정, 진입 화면, 모바일 홈 등에 공용으로 사용합니다.
 */
export function CoworkBrandMark({ size = 16, className }: CoworkBrandMarkProps) {
  const dim = size === "full" ? undefined : size;
  return (
    <svg
      width={dim}
      height={dim}
      viewBox="0 0 64 64"
      fill="none"
      className={className ? `shrink-0 ${className}` : "shrink-0"}
      aria-hidden="true"
    >
      <rect x="4" y="4" width="26" height="26" rx="3" fill="currentColor" />
      <circle cx="47" cy="17" r="13" fill="currentColor" />
      <rect x="4" y="34" width="26" height="26" rx="3" fill="currentColor" />
      <rect x="34" y="34" width="26" height="26" rx="3" fill="currentColor" />
    </svg>
  );
}

/**
 * 플러그인 아이콘 (사각형 3개 + 우하단 `+`, 사이드바 · 모바일 PhoneBar 공용).
 */
export function PluginGridIcon({ size = 16, className }: ShellIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className ? `shrink-0 ${className}` : "shrink-0"}
      aria-hidden="true"
    >
      <rect x="3" y="3" width="7.5" height="7.5" rx="2" stroke="currentColor" strokeWidth="1.6" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="2" stroke="currentColor" strokeWidth="1.6" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="2" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M17.25 14V20.5M14 17.25H20.5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * 좌측 사이드바 토글 아이콘 (◧).
 */
export function LeftSidebarIcon({ size = 15, className }: ShellIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className ? `shrink-0 ${className}` : "shrink-0"}
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="3" stroke="currentColor" strokeWidth="1.6" />
      <path d="M9 4V20" stroke="currentColor" strokeWidth="1.6" />
      <rect x="4" y="5" width="4" height="14" rx="1" fill="currentColor" fillOpacity="0.18" />
    </svg>
  );
}

/**
 * 우측 보조 패널 토글 아이콘 (◨).
 */
export function RightPanelIcon({ size = 15, className }: ShellIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className ? `shrink-0 ${className}` : "shrink-0"}
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="3" stroke="currentColor" strokeWidth="1.6" />
      <path d="M15 4V20" stroke="currentColor" strokeWidth="1.6" />
      <rect x="16" y="5" width="4" height="14" rx="1" fill="currentColor" fillOpacity="0.22" />
    </svg>
  );
}

interface CollapseChevronsIconProps extends ShellIconProps {
  collapsed?: boolean;
}

/**
 * 원형 플러그인 접기/펼치기 아이콘 (`v/^` · 접힘 상태에서는 바깥으로 펼침 모양 `^/v`).
 */
export function CollapseChevronsIcon({
  size = 12,
  collapsed = false,
  className,
}: CollapseChevronsIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className ? `shrink-0 ${className}` : "shrink-0"}
      aria-hidden="true"
    >
      {collapsed ? (
        <>
          <path
            d="M7.5 10L12 5.5L16.5 10"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M7.5 14L12 18.5L16.5 14"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      ) : (
        <>
          <path
            d="M7.5 6.5L12 10.5L16.5 6.5"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M7.5 17.5L12 13.5L16.5 17.5"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
    </svg>
  );
}

/**
 * 사이드바 접이식 섹션 라벨 뒤 작은 삼각형 캐럿 (Linear 스타일: 펼침 `▾` / 접힘 `▸` 회전).
 */
export function SidebarDisclosureCaretIcon({
  size = 8,
  className,
}: ShellIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 8 8"
      fill="currentColor"
      className={className ? `shrink-0 ${className}` : "shrink-0"}
      aria-hidden="true"
    >
      <path d="M1.45 2.4h5.1a.45.45 0 0 1 .35.73L4.35 6.23a.45.45 0 0 1-.7 0L1.1 3.13a.45.45 0 0 1 .35-.73Z" />
    </svg>
  );
}
