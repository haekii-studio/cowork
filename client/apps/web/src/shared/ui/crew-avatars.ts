import {
  avatarPixelDataUri,
  avatarPresetDataUri,
  type BiteMemberSlug,
  type GlyphMemberSlug,
} from "@haekii-studio/ui/assets/avatars";
import { hashSeed } from "@haekii-studio/ui/assets/crews";

import biteCheese3d from "@haekii-studio/ui/assets/crews/bite/3d/avatars/cheese.webp";
import biteDonut3d from "@haekii-studio/ui/assets/crews/bite/3d/avatars/donut.webp";
import biteMochi3d from "@haekii-studio/ui/assets/crews/bite/3d/avatars/mochi.webp";
import biteOnigiri3d from "@haekii-studio/ui/assets/crews/bite/3d/avatars/onigiri.webp";
import bitePudding3d from "@haekii-studio/ui/assets/crews/bite/3d/avatars/pudding.webp";

import glyphAmpersand3d from "@haekii-studio/ui/assets/crews/glyph/3d/avatars/ampersand.webp";
import glyphAsterisk3d from "@haekii-studio/ui/assets/crews/glyph/3d/avatars/asterisk.webp";
import glyphBang3d from "@haekii-studio/ui/assets/crews/glyph/3d/avatars/bang.webp";
import glyphPlus3d from "@haekii-studio/ui/assets/crews/glyph/3d/avatars/plus.webp";
import glyphTilde3d from "@haekii-studio/ui/assets/crews/glyph/3d/avatars/tilde.webp";

export type CrewId = "bite" | "glyph";
export type AvatarArtStyle = "3d" | "2d" | "pixel";

export interface AvatarColorSwatch {
  readonly id: string;
  readonly label: string;
  readonly solid: string;
}

/**
 * 팀 컬러 피커와 동일한 8색 아바타 배경 팔레트.
 */
export const AVATAR_COLOR_SWATCHES: readonly AvatarColorSwatch[] = [
  { id: "ink", label: "잉크", solid: "#14161B" },
  { id: "violet", label: "바이올렛", solid: "#7C5CE7" },
  { id: "rose", label: "로즈", solid: "#E11D48" },
  { id: "teal", label: "틸", solid: "#0D9488" },
  { id: "blue", label: "블루", solid: "#2563EB" },
  { id: "amber", label: "앰버", solid: "#D97706" },
  { id: "green", label: "그린", solid: "#16A34A" },
  { id: "orange", label: "오렌지", solid: "#EA580C" },
];

export const AVATAR_STYLE_OPTIONS: ReadonlyArray<{
  value: AvatarArtStyle;
  label: string;
}> = [
  { value: "3d", label: "피규어" },
  { value: "2d", label: "일러스트" },
  { value: "pixel", label: "픽셀" },
];

export interface CrewMemberMeta {
  readonly slug: BiteMemberSlug | GlyphMemberSlug;
  readonly label: string;
  readonly src3d: string;
}

export const BITE_AVATAR_MEMBERS: readonly CrewMemberMeta[] = [
  { slug: "donut", label: "도넛", src3d: biteDonut3d },
  { slug: "cheese", label: "치즈", src3d: biteCheese3d },
  { slug: "onigiri", label: "오니기리", src3d: biteOnigiri3d },
  { slug: "pudding", label: "푸딩", src3d: bitePudding3d },
  { slug: "mochi", label: "모찌", src3d: biteMochi3d },
];

export const GLYPH_AVATAR_MEMBERS: readonly CrewMemberMeta[] = [
  { slug: "asterisk", label: "별표", src3d: glyphAsterisk3d },
  { slug: "ampersand", label: "앰퍼샌드", src3d: glyphAmpersand3d },
  { slug: "plus", label: "플러스", src3d: glyphPlus3d },
  { slug: "tilde", label: "물결", src3d: glyphTilde3d },
  { slug: "bang", label: "느낌표", src3d: glyphBang3d },
];

const BITE_SLUGS = new Set<string>(BITE_AVATAR_MEMBERS.map((m) => m.slug));
const GLYPH_SLUGS = new Set<string>(GLYPH_AVATAR_MEMBERS.map((m) => m.slug));

const LEGACY_BOT_COLOR_HEX: Readonly<Record<string, string>> = {
  obsidian: "#14161B",
  cocoa: "#8C5B3F",
  crimson: "#DC2626",
  tangerine: "#F76B15",
  amber: "#D97706",
  emerald: "#16A34A",
  teal: "#0D9488",
  blue: "#2563EB",
  cobalt: "#2563EB",
  violet: "#7C5CE7",
  rose: "#E11D48",
};

export function isValidAvatarHex(value: string | null | undefined): boolean {
  return Boolean(value && /^#[0-9A-Fa-f]{6}$/.test(value.trim()));
}

export function normalizeAvatarColorHex(
  value: string | null | undefined,
  fallback = "#7C5CE7",
): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (isValidAvatarHex(trimmed)) return trimmed.toUpperCase();
  const mapped = LEGACY_BOT_COLOR_HEX[trimmed.toLowerCase()];
  return mapped ?? fallback;
}

/**
 * 선택한 HEX 색상을 라이트 모드 파스텔 · 다크 모드 딥 틴트 배경으로 변환합니다.
 */
export function resolveAvatarBgTint(hex: string): string {
  const normalized = normalizeAvatarColorHex(hex);
  return `light-dark(color-mix(in oklch, ${normalized} 14%, #FFFFFF), color-mix(in oklch, ${normalized} 28%, #1E2028))`;
}

export function resolveAvatarBorderTint(hex: string): string {
  const normalized = normalizeAvatarColorHex(hex);
  return `light-dark(color-mix(in oklch, ${normalized} 20%, transparent), color-mix(in oklch, ${normalized} 36%, transparent))`;
}

export function getCrewMembers(crew: CrewId): readonly CrewMemberMeta[] {
  return crew === "glyph" ? GLYPH_AVATAR_MEMBERS : BITE_AVATAR_MEMBERS;
}

/**
 * 2D(일러스트) · 픽셀 아바타 SVG Data URI.
 * (@haekii-studio/ui@0.12.0부터 2D 도넛·치즈 개선 및 24×24 pixel 크루 아트가 내장됩니다.)
 */
export function getCrewAvatarSrc(
  crew: CrewId,
  slug: BiteMemberSlug | GlyphMemberSlug,
  style: AvatarArtStyle = "3d",
): string {
  const members = getCrewMembers(crew);
  const found = members.find((m) => m.slug === slug) ?? members[0]!;
  if (style === "3d") {
    return found.src3d;
  }
  if (style === "pixel") {
    return avatarPixelDataUri({ crew, member: found.slug });
  }
  return avatarPresetDataUri({ crew, member: found.slug });
}

export function pickBiteMemberBySeed(seed: string): BiteMemberSlug {
  const idx = hashSeed(seed || "fellow") % BITE_AVATAR_MEMBERS.length;
  return BITE_AVATAR_MEMBERS[idx]!.slug as BiteMemberSlug;
}

export function pickGlyphMemberBySeed(seed: string): GlyphMemberSlug {
  const idx = hashSeed(seed || "agent") % GLYPH_AVATAR_MEMBERS.length;
  return GLYPH_AVATAR_MEMBERS[idx]!.slug as GlyphMemberSlug;
}

export function pickDefaultBgColorBySeed(seed: string): string {
  // 잉크(0번)를 제외한 채도 있는 7색을 기본 자동 배정합니다.
  const palette = AVATAR_COLOR_SWATCHES.slice(1);
  const idx = hashSeed(`${seed}:bg`) % palette.length;
  return palette[idx]!.solid;
}

export function resolveUserAvatarSpec(params: {
  seed?: string;
  member?: string | null;
  style?: AvatarArtStyle | string | null;
  bgColor?: string | null;
}): {
  member: BiteMemberSlug;
  style: AvatarArtStyle;
  bgColor: string;
  src: string;
} {
  const seed = params.seed ?? "fellow";
  const member = (
    params.member && BITE_SLUGS.has(params.member)
      ? params.member
      : pickBiteMemberBySeed(seed)
  ) as BiteMemberSlug;
  const style: AvatarArtStyle =
    params.style === "2d" ? "2d" : params.style === "pixel" ? "pixel" : "3d";
  const bgColor = isValidAvatarHex(params.bgColor)
    ? params.bgColor!.trim().toUpperCase()
    : pickDefaultBgColorBySeed(seed);
  return {
    member,
    style,
    bgColor,
    src: getCrewAvatarSrc("bite", member, style),
  };
}

export function resolveBotAvatarSpec(params: {
  seed?: string;
  shape?: string | null;
  color?: string | null;
  style?: AvatarArtStyle | string | null;
}): {
  member: GlyphMemberSlug;
  style: AvatarArtStyle;
  bgColor: string;
  src: string;
} {
  const seed = params.seed ?? params.shape ?? "agent";
  const member = (
    params.shape && GLYPH_SLUGS.has(params.shape)
      ? params.shape
      : pickGlyphMemberBySeed(seed)
  ) as GlyphMemberSlug;
  const style: AvatarArtStyle =
    params.style === "2d" ? "2d" : params.style === "pixel" ? "pixel" : "3d";
  const bgColor = normalizeAvatarColorHex(params.color, "#7C5CE7");
  return {
    member,
    style,
    bgColor,
    src: getCrewAvatarSrc("glyph", member, style),
  };
}
