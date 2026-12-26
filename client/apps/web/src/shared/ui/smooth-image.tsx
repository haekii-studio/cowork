import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { resolveHostAssetUrl } from "@/shared/api/host-connection";
import { isImageKnownLoaded, markImageLoaded } from "@/shared/lib/image-cache";

export interface SmoothImageProps {
  src: string;
  fallbackSrc?: string;
  alt: string;
  width?: number | null;
  height?: number | null;
  aspectRatio?: string;
  dominantColor?: string | null;
  fit?: "cover" | "contain";
  loading?: "lazy" | "eager";
  decoding?: "async" | "auto" | "sync";
  className?: string;
  imgClassName?: string;
  style?: CSSProperties;
}

/**
 * 지배적 색상(또는 테마 저대비 스켈레톤)으로 먼저 자리를 잡은 뒤
 * 미캐시 이미지는 디코딩 완료 시 서서히 페이드인하고, 이미 캐시된 이미지는
 * 불필요한 애니메이션 없이 즉시 표시합니다.
 */
export function SmoothImage({
  src,
  fallbackSrc,
  alt,
  width,
  height,
  aspectRatio,
  dominantColor,
  fit = "cover",
  loading = "lazy",
  decoding = "async",
  className,
  imgClassName,
  style,
}: SmoothImageProps) {
  const resolvedSrc = resolveHostAssetUrl(src);
  const resolvedFallbackSrc = fallbackSrc ? resolveHostAssetUrl(fallbackSrc) : undefined;
  const [activeSrc, setActiveSrc] = useState(resolvedSrc);
  const [prevSrcProp, setPrevSrcProp] = useState(resolvedSrc);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const knownCached = isImageKnownLoaded(activeSrc);
  const [loaded, setLoaded] = useState(knownCached);
  const [cached, setCached] = useState(knownCached);

  if (resolvedSrc !== prevSrcProp) {
    const nextCached = isImageKnownLoaded(resolvedSrc);
    setPrevSrcProp(resolvedSrc);
    setActiveSrc(resolvedSrc);
    setLoaded(nextCached);
    setCached(nextCached);
  }

  // 브라우저 HTTP/메모리 캐시 히트 시 첫 페인트 전에 동기 감지해 페이드인을 생략합니다.
  useLayoutEffect(() => {
    const el = imgRef.current;
    if (!el) return;
    if (el.complete && el.naturalWidth > 0) {
      markImageLoaded(activeSrc);
      setCached(true);
      setLoaded(true);
    }
  }, [activeSrc]);

  const handleLoad = () => {
    const el = imgRef.current;
    const finish = () => {
      markImageLoaded(activeSrc);
      setLoaded(true);
    };
    if (el && typeof el.decode === "function") {
      void el.decode().then(finish, finish);
    } else {
      finish();
    }
  };

  const handleError = () => {
    if (resolvedFallbackSrc && activeSrc !== resolvedFallbackSrc) {
      const fbCached = isImageKnownLoaded(resolvedFallbackSrc);
      setActiveSrc(resolvedFallbackSrc);
      setCached(fbCached);
      setLoaded(fbCached);
      return;
    }
    // 오류 시 스켈레톤이 무한히 돌지 않도록 멈춥니다.
    setLoaded(true);
  };

  const resolvedRatio =
    aspectRatio ?? (width && height && width > 0 && height > 0 ? `${width} / ${height}` : undefined);

  const frameStyle = {
    ...(resolvedRatio ? { aspectRatio: resolvedRatio } : undefined),
    ...(dominantColor ? { "--cowork-img-dominant": dominantColor } : undefined),
    ...style,
  } as CSSProperties;

  return (
    <span
      className={className ? `cowork-smooth-img-frame ${className}` : "cowork-smooth-img-frame"}
      style={frameStyle}
      data-fit={fit}
      data-has-dominant={dominantColor ? "" : undefined}
      data-skeleton={!dominantColor && !loaded ? "" : undefined}
      data-cached={cached ? "" : undefined}
      data-loaded={loaded ? "" : undefined}
    >
      <img
        ref={imgRef}
        src={activeSrc}
        alt={alt}
        width={width ?? undefined}
        height={height ?? undefined}
        loading={loading}
        decoding={decoding}
        onLoad={handleLoad}
        onError={handleError}
        className={imgClassName ? `cowork-smooth-img ${imgClassName}` : "cowork-smooth-img"}
      />
    </span>
  );
}
