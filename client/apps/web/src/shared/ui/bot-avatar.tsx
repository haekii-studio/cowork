import {
  AVATAR_COLOR_SWATCHES,
  GLYPH_AVATAR_MEMBERS,
  normalizeAvatarColorHex,
  resolveAvatarBgTint,
  resolveAvatarBorderTint,
  resolveBotAvatarSpec,
  type AvatarArtStyle,
} from "./crew-avatars";
import { SmoothImage } from "./smooth-image";

export type BotAvatarMood = "idle" | "thinking" | "happy";

export interface BotColorOption {
  readonly id: string;
  readonly label: string;
  readonly fill: string;
  readonly eye: string;
}

export interface BotShapeOption {
  readonly id: string;
  readonly label: string;
}

export const BOT_AVATAR_COLORS: readonly BotColorOption[] = AVATAR_COLOR_SWATCHES.map((s) => ({
  id: s.id,
  label: s.label,
  fill: s.solid,
  eye: "#FFFFFF",
}));

export const BOT_AVATAR_SHAPES: readonly BotShapeOption[] = GLYPH_AVATAR_MEMBERS.map((m) => ({
  id: m.slug,
  label: m.label,
}));

export function resolveBotColorHex(colorId: string | undefined): string {
  return normalizeAvatarColorHex(colorId, "#7C5CE7");
}

export function resolveBotColorLabel(colorId: string | undefined): string {
  const hex = resolveBotColorHex(colorId);
  return AVATAR_COLOR_SWATCHES.find((s) => s.solid.toUpperCase() === hex)?.label ?? hex;
}

export interface BotAvatarProps {
  shape?: string | null;
  color?: string | null;
  avatarStyle?: AvatarArtStyle | string | null;
  avatarUrl?: string | null;
  dominantColor?: string | null;
  name?: string;
  size?: "xs" | "s" | "m" | "l" | "xl";
  /** 하위 호환용 prop (특수문자 크루는 표정 분리 없이 깔끔한 정면 아이콘 사용) */
  mood?: BotAvatarMood;
  silhouetteOnly?: boolean;
  className?: string;
}

const SIZE_PX: Record<NonNullable<BotAvatarProps["size"]>, number> = {
  xs: 24,
  s: 36,
  m: 48,
  l: 72,
  xl: 112,
};

const SIZE_RADIUS: Record<NonNullable<BotAvatarProps["size"]>, number> = {
  xs: 7,
  s: 10,
  m: 13,
  l: 18,
  xl: 26,
};

/**
 * 워크스페이스 에이전트 아바타 공용 컴포넌트.
 * - 업로드된 이미지가 있으면 SmoothImage(지배적 색 · WebP 파생 · 캐시 인식)로 표시합니다.
 * - 없으면 Glyph Crew 5인(특수문자 크루: 피규어 3D / 일러스트 2D) + 커스텀 배경 틴트를 둥근 정사각 프레임에 렌더링합니다.
 */
export function BotAvatar({
  shape,
  color,
  avatarStyle,
  avatarUrl,
  dominantColor,
  name,
  size = "m",
  className = "",
}: BotAvatarProps) {
  const px = SIZE_PX[size];
  const radius = SIZE_RADIUS[size];
  const spec = resolveBotAvatarSpec({
    seed: name ?? shape ?? "agent",
    shape,
    color,
    style: avatarStyle,
  });

  if (avatarUrl) {
    return (
      <span
        className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden ${className}`}
        style={{ width: px, height: px, borderRadius: radius }}
        role={name ? "img" : undefined}
        aria-label={name ? `${name} 아바타` : undefined}
        aria-hidden={name ? undefined : true}
      >
        <SmoothImage
          src={avatarUrl}
          alt={name ? `${name} 아바타` : ""}
          dominantColor={dominantColor ?? null}
          fit="cover"
          width={px}
          height={px}
          className="w-full h-full overflow-hidden border border-[color-mix(in_oklch,var(--hkui-sys-color-surface-border)_65%,transparent)]"
          imgClassName="w-full h-full object-cover"
          style={{ borderRadius: radius }}
        />
      </span>
    );
  }

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden ${className}`}
      style={{
        width: px,
        height: px,
        borderRadius: radius,
        backgroundColor: resolveAvatarBgTint(spec.bgColor),
        border: `1px solid ${resolveAvatarBorderTint(spec.bgColor)}`,
      }}
      role={name ? "img" : undefined}
      aria-label={name ? `${name} 에이전트 캐릭터` : undefined}
      aria-hidden={name ? undefined : true}
    >
      <img
        src={spec.src}
        alt=""
        draggable={false}
        style={spec.style === "pixel" ? { imageRendering: "pixelated" } : undefined}
        className="w-[78%] h-[78%] object-contain select-none"
      />
    </span>
  );
}
