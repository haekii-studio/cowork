import type { ReactNode } from "react";
import {
  renderEmptyStateLineSvg,
  type EmptyStateLineKind,
} from "@haekii-studio/ui/assets/empty-state";

export type DenEmptyStateKind = EmptyStateLineKind;
export type DenEmptyStateColor = "brand" | "neutral" | "success" | "warning" | "danger";

export interface DenEmptyStateProps {
  /** 업계 표준 빈 상태 8종 (핵심 5종 + all-done · no-access · offline) */
  kind?: DenEmptyStateKind;
  /** 포인트 색. 생략하면 현재 Haekii UI 테마의 브랜드 색을 실시간으로 따른다 */
  color?: DenEmptyStateColor;
  size?: "s" | "m" | "l";
  /** 넓은 공간 풀블리드(hero, 기본) vs 모달·좁은 슬롯용(compact) */
  layout?: "hero" | "compact";
  /** 일러스트 숨김: true는 항상 숨김, "desktop"은 데스크탑 분할 뷰 좌측 리스트에서만 숨기고 모바일에서 표시 */
  hideIllustration?: boolean | "desktop";
  /** 중첩 컨테이너 내부에서도 페이지 광학 중심 배치를 적용할지 여부 */
  stage?: boolean;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}

/**
 * Haekii UI 라인 필드(line-field) 8종 기반 빈 상태.
 * 외부 이미지 로딩 없이 순수 SVG가 화면 끝까지 자연스럽게 퍼지며,
 * 포인트 색상은 현재 테마의 브랜드 색(또는 color 속성)과 라이트·다크 모드를 실시간으로 따른다.
 */
export function DenEmptyState({
  kind = "empty",
  color,
  size = "m",
  layout = "hero",
  hideIllustration = false,
  stage = false,
  title,
  description,
  actions,
}: DenEmptyStateProps) {
  const isCompact = layout === "compact";
  const resolvedSize = isCompact ? "s" : size;

  const classNames = [
    "hkui-empty-state",
    "den-empty-line",
    isCompact ? "den-empty-compact" : "den-empty-hero",
    stage ? "den-empty-stage" : "",
    hideIllustration === "desktop" ? "den-empty-hide-desktop" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classNames} data-size={resolvedSize} data-color={color}>
      {hideIllustration !== true && (
        <div
          slot="illustration"
          data-art="line-field"
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: renderEmptyStateLineSvg(kind) }}
        />
      )}
      <p className="hkui-empty-state-title">{title}</p>
      {description !== undefined && <p className="hkui-empty-state-description">{description}</p>}
      {actions !== undefined && <div slot="actions">{actions}</div>}
    </div>
  );
}
