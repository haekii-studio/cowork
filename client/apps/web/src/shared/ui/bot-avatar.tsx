import type { ReactNode } from "react";
import { resolveHostAssetUrl } from "@/shared/api/host-connection";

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

export const BOT_AVATAR_COLORS: readonly BotColorOption[] = [
  { id: "obsidian", label: "먹색", fill: "#14161B", eye: "#ffffff" },
  { id: "cocoa", label: "코코아", fill: "#8c5b3f", eye: "#ffffff" },
  { id: "crimson", label: "크림슨", fill: "#DC2626", eye: "#ffffff" },
  { id: "tangerine", label: "탠저린", fill: "#f76b15", eye: "#ffffff" },
  { id: "amber", label: "앰버", fill: "#f5a524", eye: "#14161B" },
  { id: "emerald", label: "에메랄드", fill: "#34c769", eye: "#ffffff" },
  { id: "teal", label: "틸", fill: "#28b4a6", eye: "#ffffff" },
  { id: "blue", label: "블루", fill: "#2563EB", eye: "#ffffff" },
  { id: "violet", label: "바이올렛", fill: "#7C5CE7", eye: "#ffffff" },
  { id: "rose", label: "로즈", fill: "#ec4899", eye: "#ffffff" },
];

export const BOT_AVATAR_SHAPES: readonly BotShapeOption[] = [
  { id: "cat", label: "고양이" },
  { id: "bunny", label: "토끼" },
  { id: "ghost", label: "유령" },
  { id: "robot", label: "로봇" },
  { id: "sprout", label: "새싹" },
  { id: "cloud", label: "구름" },
  { id: "star", label: "별" },
  { id: "bulb", label: "전구" },
  { id: "triangle", label: "세모" },
  { id: "circle", label: "동글이" },
  { id: "blob", label: "말랑이" },
  { id: "square", label: "네모" },
  { id: "pill", label: "알약" },
  { id: "hexagon", label: "육각" },
  { id: "drop", label: "물방울" },
  { id: "shield", label: "방패" },
];

function resolveColor(colorId: string | undefined): BotColorOption {
  const normalized = colorId === "cobalt" ? "blue" : colorId;
  return (
    BOT_AVATAR_COLORS.find((c) => c.id === normalized) ??
    BOT_AVATAR_COLORS[7]!
  );
}

export function resolveBotColorHex(colorId: string | undefined): string {
  return resolveColor(colorId).fill;
}

export function resolveBotColorLabel(colorId: string | undefined): string {
  return resolveColor(colorId).label;
}

function renderSilhouette(shape: string, fill: string): ReactNode {
  switch (shape) {
    case "ghost":
      return (
        <path
          d="M22 52C22 30 34 18 50 18C66 18 78 30 78 52V78C78 82 73 84 70 81L64 76C61 73.5 57 73.5 54 76L50 80L46 76C43 73.5 39 73.5 36 76L30 81C27 84 22 82 22 78V52Z"
          fill={fill}
        />
      );
    case "wizard":
      return (
        <>
          <path d="M50 13L72 58H28L50 13Z" fill={fill} />
          <ellipse cx="50" cy="64" rx="34" ry="12" fill={fill} />
          <path d="M30 62C30 76 38 84 50 84C62 84 70 76 70 62Z" fill={fill} />
        </>
      );
    case "robot":
      return (
        <>
          <rect x="47" y="12" width="6" height="12" rx="3" fill={fill} />
          <circle cx="50" cy="12" r="5" fill={fill} />
          <rect x="18" y="24" width="64" height="58" rx="18" fill={fill} />
          <rect x="10" y="44" width="8" height="18" rx="4" fill={fill} />
          <rect x="82" y="44" width="8" height="18" rx="4" fill={fill} />
        </>
      );
    case "sprout":
      return (
        <>
          <path d="M50 38C50 22 62 14 75 16C74 28 65 37 50 38Z" fill={fill} />
          <path d="M50 38C50 24 38 16 25 18C26 30 35 37 50 38Z" fill={fill} />
          <rect x="26" y="38" width="48" height="44" rx="16" fill={fill} />
        </>
      );
    case "shield":
      return (
        <path
          d="M50 14L79 25V51C79 68 66 79 50 86C34 79 21 68 21 51V25L50 14Z"
          fill={fill}
        />
      );
    case "bulb":
      return (
        <>
          <circle cx="50" cy="44" r="28" fill={fill} />
          <rect x="35" y="65" width="30" height="14" rx="7" fill={fill} />
          <rect x="40" y="79" width="20" height="7" rx="3.5" fill={fill} />
        </>
      );
    case "star":
      return (
        <path
          d="M50 12L60.8 33.8L85 37.3L67.5 54.4L71.6 78.5L50 67.1L28.4 78.5L32.5 54.4L15 37.3L39.2 33.8L50 12Z"
          stroke={fill}
          strokeWidth="6"
          strokeLinejoin="round"
          fill={fill}
        />
      );
    case "cloud":
      return (
        <path
          d="M32 76H70C79 76 86 69 86 60C86 52 80 45 72 44C70 30 58 21 44 23C33 25 25 34 24 45C17 47 13 53 13 60C13 69 21 76 32 76Z"
          fill={fill}
        />
      );
    case "bunny":
      return (
        <>
          <rect x="28" y="10" width="14" height="36" rx="7" fill={fill} />
          <rect x="58" y="10" width="14" height="36" rx="7" fill={fill} />
          <rect x="20" y="34" width="60" height="48" rx="24" fill={fill} />
        </>
      );
    case "rocket":
      return (
        <>
          <path d="M50 12C65 24 72 42 70 68H30C28 42 35 24 50 12Z" fill={fill} />
          <path d="M30 52L16 68L30 70Z" fill={fill} />
          <path d="M70 52L84 68L70 70Z" fill={fill} />
          <rect x="38" y="68" width="24" height="12" rx="6" fill={fill} />
        </>
      );
    case "mug":
      return (
        <>
          <rect x="18" y="24" width="54" height="58" rx="16" fill={fill} />
          <path
            d="M72 36H80C85.5 36 89 40 89 46V54C89 60 85.5 64 80 64H72"
            stroke={fill}
            strokeWidth="9"
            strokeLinecap="round"
            fill="none"
          />
        </>
      );
    case "circle":
      return <circle cx="50" cy="50" r="34" fill={fill} />;
    case "square":
      return <rect x="18" y="18" width="64" height="64" rx="20" fill={fill} />;
    case "pill":
      return <rect x="14" y="28" width="72" height="44" rx="22" fill={fill} />;
    case "triangle":
      return (
        <path
          d="M44 18C46.8 13 53.2 13 56 18L82 68C84.8 73.2 81.1 80 75.2 80H24.8C18.9 80 15.2 73.2 18 68L44 18Z"
          fill={fill}
        />
      );
    case "hexagon":
      return (
        <path
          d="M46 15.5C48.5 14 51.5 14 54 15.5L78 29.5C80.5 31 82 33.6 82 36.5V63.5C82 66.4 80.5 69 78 70.5L54 84.5C51.5 86 48.5 86 46 84.5L22 70.5C19.5 69 18 66.4 18 63.5V36.5C18 33.6 19.5 31 22 29.5L46 15.5Z"
          fill={fill}
        />
      );
    case "drop":
      return (
        <path
          d="M50 14C50 14 78 44 78 60C78 75.5 65.5 86 50 86C34.5 86 22 75.5 22 60C22 44 50 14 50 14Z"
          fill={fill}
        />
      );
    case "blob":
      // circle(동글이)과 작은 실루엣(26px)에서도 확실히 구분되도록 4엽 말랑이 윤곽으로 그립니다.
      return (
        <path
          d="M50 14C62 14 66 24 75 27C84 30 89 41 85 52C82 61 77 65 73 74C68 85 57 88 46 84C38 81 33 77 24 73C14 68 11 55 16 44C20 35 28 31 32 22C36 14 42 14 50 14Z"
          fill={fill}
        />
      );
    case "cat":
    default:
      return (
        <>
          <path d="M24 44L22 18C22 14.5 26 13 28.5 15.5L43 29Z" fill={fill} />
          <path d="M76 44L78 18C78 14.5 74 13 71.5 15.5L57 29Z" fill={fill} />
          <rect x="20" y="26" width="60" height="56" rx="24" fill={fill} />
        </>
      );
  }
}

function eyeVerticalOffset(shape: string): number {
  if (shape === "wizard" || shape === "triangle" || shape === "drop") return 58;
  if (shape === "sprout" || shape === "bunny" || shape === "cloud") return 56;
  if (shape === "rocket") return 49;
  if (shape === "mug") return 51;
  return 52;
}

export interface BotAvatarProps {
  shape?: string;
  color?: string;
  avatarUrl?: string | null;
  name?: string;
  size?: "xs" | "s" | "m" | "l" | "xl";
  mood?: BotAvatarMood;
  /** 피커용 순수 실루엣(눈 생략) 모드 */
  silhouetteOnly?: boolean;
  className?: string;
}

const SIZE_PX: Record<NonNullable<BotAvatarProps["size"]>, number> = {
  xs: 26,
  s: 36,
  m: 48,
  l: 72,
  xl: 144,
};

/**
 * 봇 스튜디오 및 채팅 전역에서 사용하는 플랫 기하학 벡터 봇 캐릭터 아바타.
 * 16종 모양 × 10종 색상과 기본·생각 중·완료 3가지 표정을 지원합니다.
 */
export function BotAvatar({
  shape = "triangle",
  color = "violet",
  avatarUrl,
  name,
  size = "m",
  mood = "idle",
  silhouetteOnly = false,
  className,
}: BotAvatarProps) {
  const px = SIZE_PX[size];
  const palette = resolveColor(color);
  const eyeY = eyeVerticalOffset(shape);
  const eyeLeftX = shape === "mug" ? 41 : 49;
  const eyeRightX = shape === "mug" ? 55 : 63;

  if (avatarUrl) {
    return (
      <span
        className={`cowork-bot-avatar cowork-bot-avatar-photo ${className ?? ""}`}
        data-size={size}
        data-mood={mood}
        style={{ width: px, height: px }}
      >
        <img src={resolveHostAssetUrl(avatarUrl)} alt={name ? `${name} 아바타` : "에이전트 아바타"} />
      </span>
    );
  }

  return (
    <span
      className={`cowork-bot-avatar ${className ?? ""}`}
      data-size={size}
      data-mood={mood}
      style={{ width: px, height: px }}
      role={name ? "img" : undefined}
      aria-label={name ? `${name} 캐릭터` : undefined}
      aria-hidden={name ? undefined : true}
    >
      <svg viewBox="0 0 100 100" width={px} height={px} fill="none" className="cowork-bot-avatar-svg">
        {renderSilhouette(shape, palette.fill)}

        {silhouetteOnly ? null : mood === "happy" ? (
          <g className="cowork-bot-eyes" stroke={palette.eye} strokeWidth="5.5" strokeLinecap="round" fill="none">
            <path d={`M${eyeLeftX - 5.5} ${eyeY + 1}C${eyeLeftX - 3} ${eyeY - 5} ${eyeLeftX + 3} ${eyeY - 5} ${eyeLeftX + 5.5} ${eyeY + 1}`} />
            <path d={`M${eyeRightX - 5.5} ${eyeY + 1}C${eyeRightX - 3} ${eyeY - 5} ${eyeRightX + 3} ${eyeY - 5} ${eyeRightX + 5.5} ${eyeY + 1}`} />
          </g>
        ) : mood === "thinking" ? (
          <g className="cowork-bot-eyes-thinking" fill={palette.eye} transform={`rotate(-10 ${eyeLeftX + 7} ${eyeY})`}>
            <rect x={eyeLeftX - 3} y={eyeY - 7} width="6" height="13" rx="3" />
            <rect x={eyeRightX - 3} y={eyeY - 3.5} width="6" height="9" rx="3" />
          </g>
        ) : (
          <g className="cowork-bot-eyes-idle" fill={palette.eye} transform={`rotate(-11 ${eyeLeftX + 7} ${eyeY})`}>
            <rect x={eyeLeftX - 3} y={eyeY - 6.5} width="6" height="13" rx="3" />
            <rect x={eyeRightX - 3} y={eyeY - 6.5} width="6" height="13" rx="3" />
          </g>
        )}
      </svg>
    </span>
  );
}
