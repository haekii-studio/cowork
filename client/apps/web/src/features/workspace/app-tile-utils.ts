const APP_TILE_PALETTE = [
  "#2563EB",
  "#16A34A",
  "#EA580C",
  "#0D9488",
  "#7C5CE7",
  "#D97706",
  "#E11D48",
];

/**
 * 플러그인(인앱) 슬러그 기반 고유 타일 색상을 결정론적으로 선택합니다.
 */
export function resolveAppTileColor(slug: string): string {
  let hash = 0;
  for (let i = 0; i < slug.length; i += 1) {
    hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  }
  return APP_TILE_PALETTE[hash % APP_TILE_PALETTE.length]!;
}
