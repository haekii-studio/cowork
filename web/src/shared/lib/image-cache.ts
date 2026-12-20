const loadedImageUrls = new Set<string>();

/**
 * 현재 세션에서 이미 디코딩·표시 완료된 이미지 URL을 기록합니다.
 * 브라우저 캐시 히트 시 과도한 페이드인 재연출 없이 즉시 표시하기 위해 사용합니다.
 */
export function markImageLoaded(src: string | null | undefined): void {
  if (!src) return;
  loadedImageUrls.add(src);
}

export function isImageKnownLoaded(src: string | null | undefined): boolean {
  if (!src) return false;
  return loadedImageUrls.has(src);
}
