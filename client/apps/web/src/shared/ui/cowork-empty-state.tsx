import type { ReactNode } from "react";
import { EmptyState } from "@haekii-studio/ui-react";
import type { CrewId } from "@haekii-studio/ui/assets/crews";
import {
  scene2dDataUri,
  type EmptyStateLineKind,
} from "@haekii-studio/ui/assets/empty-state";
import { useCoworkTheme } from "@/app/providers/theme-store";
import {
  mapToSceneKind,
  resolveCrewScene3d,
  resolveLineFallbackKind,
} from "./crew-scenes";

export type CoworkEmptyStateKind = EmptyStateLineKind | "welcome" | "done";
export type CoworkEmptyStateColor = "brand" | "neutral" | "info" | "success" | "warning" | "danger";

export interface CoworkEmptyStateProps {
  /** 상태 일러스트 종류 (핵심 5종 + welcome · done · all-done · no-access · offline) */
  kind?: CoworkEmptyStateKind;
  /** 사용할 크루. 생략하면 화면 설정의 현재 크루(기본 Bite Crew)를 따른다 */
  crew?: CrewId;
  /** 일러스트 스타일. 기본은 3d 매트 WebP(no-access · offline은 line-field 폴백) */
  art?: "3d" | "2d" | "line-field";
  /** 라인 필드 포인트 색. 생략하면 현재 Haekii UI 테마의 브랜드 색을 실시간으로 따른다 */
  color?: CoworkEmptyStateColor;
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
 * Haekii UI v0.9.0 크루 씬(Scenes) 및 라인 필드(line-field) 기반 빈 상태.
 * 기본은 선택된 크루(Bite Crew 기본, Glyph Crew 전환 가능)의 3D 매트 WebP이며,
 * `no-access` · `offline`은 테마 연동 순수 SVG 라인 필드로 자동 폴백합니다.
 */
export function CoworkEmptyState({
  kind = "empty",
  crew: crewProp,
  art = "3d",
  color,
  size = "m",
  layout = "hero",
  hideIllustration = false,
  stage = false,
  title,
  description,
  actions,
}: CoworkEmptyStateProps) {
  const { crew: themeCrew } = useCoworkTheme();
  const activeCrew = crewProp ?? themeCrew;
  const isCompact = layout === "compact";
  const resolvedSize = isCompact ? "s" : size;

  const scene3d = art === "3d" ? resolveCrewScene3d(activeCrew, kind) : null;
  const scene2dKind = art === "2d" ? mapToSceneKind(kind) : null;
  const usesLineField = hideIllustration !== true && !scene3d && !scene2dKind;

  const classNames = [
    usesLineField ? "cowork-empty-line" : "",
    isCompact ? "cowork-empty-compact" : "cowork-empty-hero",
    stage ? "cowork-empty-stage" : "",
    hideIllustration === "desktop" ? "cowork-empty-hide-desktop" : "",
  ]
    .filter(Boolean)
    .join(" ");

  if (hideIllustration === true) {
    return (
      <EmptyState
        className={classNames}
        size={resolvedSize}
        color={color}
        title={title}
        description={description}
        actions={actions}
      />
    );
  }

  if (scene3d) {
    return (
      <EmptyState
        className={classNames}
        size={resolvedSize}
        color={color}
        art="3d"
        illustration={<img src={scene3d} alt="" loading="lazy" decoding="async" />}
        title={title}
        description={description}
        actions={actions}
      />
    );
  }

  if (scene2dKind) {
    return (
      <EmptyState
        className={classNames}
        size={resolvedSize}
        color={color}
        art="2d"
        illustration={<img src={scene2dDataUri(activeCrew, scene2dKind)} alt="" />}
        title={title}
        description={description}
        actions={actions}
      />
    );
  }

  return (
    <EmptyState
      className={classNames}
      size={resolvedSize}
      color={color}
      scene={resolveLineFallbackKind(kind)}
      title={title}
      description={description}
      actions={actions}
    />
  );
}
