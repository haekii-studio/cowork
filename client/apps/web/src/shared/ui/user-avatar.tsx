import type { CSSProperties } from "react";
import {
  resolveAvatarBgTint,
  resolveAvatarBorderTint,
  resolveUserAvatarSpec,
  type AvatarArtStyle,
} from "./crew-avatars";
import { SmoothImage } from "./smooth-image";

export interface UserAvatarProps {
  seed?: string;
  member?: string | null;
  avatarStyle?: AvatarArtStyle | string | null;
  bgColor?: string | null;
  avatarUrl?: string | null;
  dominantColor?: string | null;
  name?: string;
  size?: number;
  presenceColor?: string;
  presenceBorderColor?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * 사용자(멤버) 원형 아바타 공용 컴포넌트.
 * - 업로드된 이미지가 있으면 SmoothImage(지배적 색 · WebP 파생 · 캐시 인식)로 표시합니다.
 * - 없으면 Bite Crew 5인(피규어 3D / 일러스트 2D)과 커스텀 배경 틴트를 렌더링합니다.
 */
export function UserAvatar({
  seed,
  member,
  avatarStyle,
  bgColor,
  avatarUrl,
  dominantColor,
  name,
  size = 36,
  presenceColor,
  presenceBorderColor = "var(--hkui-sys-color-surface-default)",
  className = "",
  style,
}: UserAvatarProps) {
  const spec = resolveUserAvatarSpec({
    seed: seed ?? name ?? "cowork",
    member,
    style: avatarStyle,
    bgColor,
  });

  const dotSize = Math.max(8, Math.round(size * 0.28));

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width: size, height: size, ...style }}
      role={name ? "img" : undefined}
      aria-label={name ? `${name} 아바타` : undefined}
      aria-hidden={name ? undefined : true}
    >
      {avatarUrl ? (
        <SmoothImage
          src={avatarUrl}
          alt={name ? `${name} 아바타` : ""}
          dominantColor={dominantColor ?? null}
          fit="cover"
          width={size}
          height={size}
          className="w-full h-full rounded-full overflow-hidden border border-[color-mix(in_oklch,var(--hkui-sys-color-surface-border)_65%,transparent)]"
          imgClassName="w-full h-full object-cover"
        />
      ) : (
        <span
          className="w-full h-full rounded-full inline-flex items-center justify-center overflow-hidden"
          style={{
            backgroundColor: resolveAvatarBgTint(spec.bgColor),
            border: `1px solid ${resolveAvatarBorderTint(spec.bgColor)}`,
          }}
        >
          <img
            src={spec.src}
            alt=""
            draggable={false}
            style={spec.style === "pixel" ? { imageRendering: "pixelated" } : undefined}
            className="w-[82%] h-[82%] object-contain select-none"
          />
        </span>
      )}

      {presenceColor ? (
        <span
          className="absolute -bottom-[1px] -right-[1px] rounded-full border-2"
          style={{
            width: dotSize,
            height: dotSize,
            backgroundColor: presenceColor,
            borderColor: presenceBorderColor,
          }}
          aria-hidden="true"
        />
      ) : null}
    </span>
  );
}
