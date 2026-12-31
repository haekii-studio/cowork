import type { ReactNode } from "react";

export interface SettingRowProps {
  title: ReactNode;
  description?: ReactNode;
  control: ReactNode;
  /**
   * - `inline`(기본): 모바일·데스크톱 모두 좌우 1행 배치(토글, 2~3옵션 짧은 세그먼트, 보조 버튼).
   * - `stack`: 모바일에서는 위 텍스트 / 아래 풀폭 컨트롤, `sm:` 이상에서는 좌우 배치(3~4옵션 긴 세그먼트).
   */
  layout?: "inline" | "stack";
  className?: string;
}

/**
 * 개인·관리자 설정 화면의 공용 행 레이아웃.
 * 왼쪽 텍스트는 `flex-1 min-w-0 break-keep`으로 오른쪽 컨트롤에 닿지 않게 여백을 유지합니다.
 */
export function SettingRow({
  title,
  description,
  control,
  layout = "inline",
  className = "",
}: SettingRowProps) {
  const rowClass =
    layout === "stack"
      ? "py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4"
      : "py-4 flex items-center justify-between gap-4";

  return (
    <div className={className ? `${rowClass} ${className}` : rowClass}>
      <div className="flex flex-col gap-0.5 min-w-0 flex-1 pr-1 break-keep">
        <span className="text-[14px] md:text-[13.5px] font-medium text-normal">{title}</span>
        {description ? (
          <span className="text-[12.5px] leading-[1.45] text-quiet">{description}</span>
        ) : null}
      </div>
      <div className={layout === "stack" ? "w-full sm:w-auto shrink-0" : "shrink-0"}>
        {control}
      </div>
    </div>
  );
}
