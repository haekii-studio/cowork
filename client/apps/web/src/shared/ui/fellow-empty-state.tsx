import type { ReactNode } from "react";
import { EmptyState } from "@haekii-studio/ui-react";
import type { CrewId } from "@haekii-studio/ui/assets/crews";
import { scene2dDataUri } from "@haekii-studio/ui/assets/empty-state";
import { useFellowTheme } from "@/shared/model/theme-store";
import {
  mapToSceneKind,
  resolveCrewScene3d,
  type FellowEmptyStateKind,
} from "./crew-scenes";

export type { FellowEmptyStateKind };

export interface FellowEmptyStateProps {
  /** 상태 일러스트 종류 (핵심 7종 + all-done · no-access · offline 매핑) */
  kind?: FellowEmptyStateKind;
  /** 사용할 크루. 생략하면 화면 설정의 현재 크루(기본 Bite Crew)를 따른다 */
  crew?: CrewId;
  /** 일러스트 스타일. 기본은 3d 클레이 WebP */
  art?: "3d" | "2d";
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
 * Haekii UI 크루 씬(Scenes) 기반 빈 상태.
 * 기본은 선택된 크루(Bite Crew 기본, Glyph Crew 전환 가능)의 3D 클레이 WebP이며,
 * `all-done`은 `done`으로, `no-access` · `offline`은 `error`로 매핑합니다.
 */
export function FellowEmptyState({
  kind = "empty",
  crew: crewProp,
  art = "3d",
  size = "m",
  layout = "hero",
  hideIllustration = false,
  stage = false,
  title,
  description,
  actions,
}: FellowEmptyStateProps) {
  const { crew: themeCrew } = useFellowTheme();
  const activeCrew = crewProp ?? themeCrew;
  const isCompact = layout === "compact";
  const resolvedSize = isCompact ? "s" : size;

  const classNames = [
    isCompact ? "fellow-empty-compact" : "fellow-empty-hero",
    stage ? "fellow-empty-stage" : "",
    hideIllustration === "desktop" ? "fellow-empty-hide-desktop" : "",
  ]
    .filter(Boolean)
    .join(" ");

  if (hideIllustration === true) {
    return (
      <EmptyState
        className={classNames}
        size={resolvedSize}
        title={title}
        description={description}
        actions={actions}
      />
    );
  }

  if (art === "2d") {
    const sceneKind = mapToSceneKind(kind);
    return (
      <EmptyState
        className={classNames}
        size={resolvedSize}
        art="2d"
        illustration={<img src={scene2dDataUri(activeCrew, sceneKind)} alt="" />}
        title={title}
        description={description}
        actions={actions}
      />
    );
  }

  const scene3d = resolveCrewScene3d(activeCrew, kind);
  return (
    <EmptyState
      className={classNames}
      size={resolvedSize}
      art="3d"
      illustration={<img src={scene3d} alt="" loading="lazy" decoding="async" />}
      title={title}
      description={description}
      actions={actions}
    />
  );
}
