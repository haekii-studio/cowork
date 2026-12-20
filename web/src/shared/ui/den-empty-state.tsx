import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { EmptyState } from "@haekii-studio/ui-react";
import type { EmptyStateKind } from "@haekii-studio/ui/assets/empty-state";
import compactEmpty01 from "@/shared/assets/empty-state/empty-01.webp";
import wideEmpty from "@/shared/assets/empty-state/empty-wide.webp";
import compactError01 from "@/shared/assets/empty-state/error-01.webp";
import wideError from "@/shared/assets/empty-state/error-wide.webp";
import compactNotFound01 from "@/shared/assets/empty-state/not-found-01.webp";
import wideNotFound from "@/shared/assets/empty-state/not-found-wide.webp";
import compactSearch01 from "@/shared/assets/empty-state/search-01.webp";
import wideSearch from "@/shared/assets/empty-state/search-wide.webp";
import compactUnselected01 from "@/shared/assets/empty-state/unselected-01.webp";
import wideUnselected from "@/shared/assets/empty-state/unselected-wide.webp";
import { isImageKnownLoaded, markImageLoaded } from "@/shared/lib/image-cache";

const WIDE_ART_MAP: Record<EmptyStateKind, string> = {
  empty: wideEmpty,
  search: wideSearch,
  "not-found": wideNotFound,
  error: wideError,
  unselected: wideUnselected,
};

const COMPACT_ART_MAP: Record<EmptyStateKind, string> = {
  empty: compactEmpty01,
  search: compactSearch01,
  "not-found": compactNotFound01,
  error: compactError01,
  unselected: compactUnselected01,
};

export interface DenEmptyStateProps {
  kind?: EmptyStateKind;
  size?: "s" | "m" | "l";
  /** 와이드 풀-블리드 상단 페이드(hero, 기본) vs 모달·좁은 슬롯용 소형 타원(compact) */
  layout?: "hero" | "compact";
  /** 일러스트 숨김: true는 항상 숨김, "desktop"은 데스크탑 분할 뷰 좌측 리스트에서 숨기고 모바일 단독 화면에서만 표시 */
  hideIllustration?: boolean | "desktop";
  /** 중첩 컨테이너 내부에서도 페이지 광학 중심(세로 약 42%) 배치를 적용할지 여부 */
  stage?: boolean;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}

/**
 * Den 시그니처 풀컬러 베이어 디더링 화풍의 빈 상태 일러스트를 렌더링합니다.
 * 기본(hero)은 큼직한 와이드 풀-블리드 상단 페이드로 배경에 자연스럽게 녹아들며,
 * 캐시 히트 시 즉시 표시하고 최초 로드 시에만 부드럽게 페이드인합니다.
 */
export function DenEmptyState({
  kind = "empty",
  size = "m",
  layout = "hero",
  hideIllustration = false,
  stage = false,
  title,
  description,
  actions,
}: DenEmptyStateProps) {
  const isHero = layout === "hero";
  const src = isHero ? WIDE_ART_MAP[kind] : COMPACT_ART_MAP[kind];
  const [prevSrc, setPrevSrc] = useState(src);
  const imgRef = useRef<HTMLImageElement>(null);
  const [cached, setCached] = useState(() => isImageKnownLoaded(src));
  const [loaded, setLoaded] = useState(() => isImageKnownLoaded(src));

  if (src !== prevSrc) {
    const nextCached = isImageKnownLoaded(src);
    setPrevSrc(src);
    setCached(nextCached);
    setLoaded(nextCached);
  }

  useLayoutEffect(() => {
    if (hideIllustration === true) return;
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      markImageLoaded(src);
      setCached(true);
      setLoaded(true);
    }
  }, [src, hideIllustration]);

  const classNames = [
    "den-empty-dither",
    isHero ? "den-empty-hero" : "den-empty-compact",
    stage ? "den-empty-stage" : "",
    hideIllustration === "desktop" ? "den-empty-hide-desktop" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <EmptyState
      size={size}
      art="pixel-8bit"
      className={classNames}
      illustration={
        hideIllustration === true ? undefined : (
          <img
            ref={imgRef}
            src={src}
            alt=""
            width={isHero ? 1080 : 720}
            height={isHero ? 600 : 480}
            decoding="async"
            className={
              isHero
                ? "den-smooth-asset-img den-empty-dither-art den-empty-hero-art"
                : "den-smooth-asset-img den-empty-dither-art"
            }
            data-loaded={loaded ? "" : undefined}
            data-cached={cached ? "" : undefined}
            onLoad={() => {
              const el = imgRef.current;
              const finish = () => {
                markImageLoaded(src);
                setLoaded(true);
              };
              if (el && typeof el.decode === "function") {
                void el.decode().then(finish, finish);
              } else {
                finish();
              }
            }}
          />
        )
      }
      title={title}
      description={description}
      actions={actions}
    />
  );
}
