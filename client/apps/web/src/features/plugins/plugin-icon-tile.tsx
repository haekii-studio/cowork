import { resolveHostAssetUrl } from "@/shared/api/host-connection";
import type { CatalogItemType, PluginCapability } from "@/shared/api/types";
import { Icon, type IconName } from "@/shared/ui/icon";

interface TileTone {
  readonly bg: string;
  readonly fg: string;
  readonly border?: string;
}

const TILE_TONES: readonly TileTone[] = [
  { bg: "#14161B", fg: "#FFFFFF" },
  { bg: "#ECFDF3", fg: "#157347" },
  { bg: "#EFF6FF", fg: "#1D4ED8" },
  { bg: "#EEF2FF", fg: "#3730A3" },
  { bg: "#FEF6E7", fg: "#A15C07" },
  { bg: "#F4F4F5", fg: "#14161B", border: "var(--hkui-sys-color-surface-border)" },
  { bg: "#FFF1F2", fg: "#BE123C" },
  { bg: "#F0FDFA", fg: "#0F766E" },
];

function hashString(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function pickTileIcon(
  slug: string,
  itemType: CatalogItemType,
  capabilities: readonly PluginCapability[] = [],
  tags: readonly string[] = [],
): IconName {
  const haystack = `${slug} ${tags.join(" ")}`.toLowerCase();
  if (haystack.includes("git") || haystack.includes("release") || haystack.includes("deploy")) {
    return "git-branch";
  }
  if (haystack.includes("ui") || haystack.includes("design") || haystack.includes("css")) {
    return "palette";
  }
  if (haystack.includes("security") || haystack.includes("auth") || haystack.includes("shield")) {
    return "shield-lock";
  }
  if (haystack.includes("doc") || haystack.includes("guide") || haystack.includes("spec")) {
    return "document";
  }
  if (haystack.includes("code") || haystack.includes("api") || haystack.includes("backend")) {
    return "code";
  }
  if (haystack.includes("hr") || haystack.includes("ops") || haystack.includes("office")) {
    return "buildings";
  }
  if (capabilities.includes("mcp")) return "plug";
  if (capabilities.includes("ui")) return "buildings";
  switch (itemType) {
    case "app":
      return "buildings";
    case "skill":
      return "sparkles";
    case "guide":
      return "document";
    case "mcp":
      return "plug";
    case "bundle":
      return "layers";
  }
}

export interface PluginIconTileProps {
  slug: string;
  title: string;
  itemType: CatalogItemType;
  iconUrl?: string | null;
  capabilities?: readonly PluginCapability[];
  tags?: readonly string[];
  /** sm: 36px (목록), md: 44px (상세/모바일 추천), lg: 48px (데스크톱 추천 무대) */
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<PluginIconTileProps["size"]>, { box: string; icon: number; img: string }> = {
  sm: { box: "w-9 h-9 rounded-[10px]", icon: 19, img: "w-full h-full object-cover" },
  md: { box: "w-11 h-11 rounded-[12px]", icon: 22, img: "w-full h-full object-cover" },
  lg: { box: "w-12 h-12 rounded-[14px]", icon: 24, img: "w-full h-full object-cover" },
};

/**
 * Stitch V2 P-1 · P-2 · P-1M 규격의 플러그인 아이콘 타일.
 * 등록된 iconUrl이 있으면 이미지를 표시하고, 없으면 슬러그 기반 절제된 색조와 Solar duotone 아이콘을 조합합니다.
 */
export function PluginIconTile({
  slug,
  title,
  itemType,
  iconUrl,
  capabilities = [],
  tags = [],
  size = "sm",
  className = "",
}: PluginIconTileProps) {
  const sizing = SIZE_CLASSES[size];

  if (iconUrl) {
    return (
      <span
        className={`${sizing.box} bg-surface border border-surface inline-flex items-center justify-center shrink-0 overflow-hidden ${className}`}
        aria-hidden="true"
      >
        <img
          src={resolveHostAssetUrl(iconUrl)}
          alt=""
          className={sizing.img}
          loading="lazy"
        />
      </span>
    );
  }

  const tone = TILE_TONES[hashString(slug || title) % TILE_TONES.length] ?? TILE_TONES[0]!;
  const iconName = pickTileIcon(slug, itemType, capabilities, tags);

  return (
    <span
      className={`${sizing.box} inline-flex items-center justify-center shrink-0 ${className}`}
      style={{
        backgroundColor: tone.bg,
        color: tone.fg,
        border: tone.border ? `1px solid ${tone.border}` : undefined,
      }}
      aria-hidden="true"
    >
      <Icon name={iconName} variant="duotone" size={sizing.icon} />
    </span>
  );
}
