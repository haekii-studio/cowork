// @iconify-json/solar에서 Cowork가 쓰는 아이콘만 linear · bold-duotone · bold 3가지 스타일로 미리 추출한다.
// 외부 CDN 요청 없이 오프라인 PWA에서도 동작하며 실제 쓰는 아이콘만 번들에 포함한다.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import solar from "@iconify-json/solar/icons.json" with { type: "json" };
import { getIconData, iconToSVG } from "@iconify/utils";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const configPath = join(root, "src/shared/config/icons.ts");
const outPath = join(root, "src/shared/ui/solar-icons.gen.ts");

const source = readFileSync(configPath, "utf8");
const block = source.match(/export const COWORK_ICONS = \{([\s\S]*?)\} as const;/)?.[1];
if (!block) throw new Error("src/shared/config/icons.ts에서 COWORK_ICONS를 찾지 못했습니다.");

const VARIANT_SUFFIX = {
  linear: "-linear",
  duotone: "-bold-duotone",
  solid: "-bold",
};

// solid(-bold) 변형은 앱 전역에서 실제 solid로 호출되는 아이콘만 추출해 번들 크기를 줄입니다.
const SOLID_ICON_KEYS = new Set(["bookmark", "star", "menu-dots-vertical"]);

const entries = {};
let variantCount = 0;
for (const match of block.matchAll(/(?:"([^"]+)"|([a-zA-Z0-9_-]+))\s*:\s*"([^"]+)"/g)) {
  const key = match[1] ?? match[2];
  const base = match[3];
  const variants = {};
  for (const [variant, suffix] of Object.entries(VARIANT_SUFFIX)) {
    if (variant === "solid" && !SOLID_ICON_KEYS.has(key)) continue;
    const data = getIconData(solar, `${base}${suffix}`) ?? getIconData(solar, `${base}-linear`);
    if (!data) throw new Error(`Solar 아이콘을 찾을 수 없습니다: ${base}${suffix}`);
    const { attributes, body } = iconToSVG(data);
    variants[variant] = { viewBox: attributes.viewBox ?? "0 0 24 24", body };
    variantCount += 1;
  }
  entries[key] = variants;
}

const content = `// 이 파일은 scripts/build-icons.mjs가 자동 생성합니다. 직접 수정하지 마세요.
import type { IconName } from "@/shared/config/icons";

export interface SolarIconSvg {
  readonly viewBox: string;
  readonly body: string;
}

export type SolarIconEntry = Readonly<
  Record<"linear" | "duotone", SolarIconSvg> & Partial<Record<"solid", SolarIconSvg>>
>;

export const SOLAR_ICONS: Readonly<Record<IconName, SolarIconEntry>> =
  ${JSON.stringify(entries)};
`;

writeFileSync(outPath, content, "utf8");
console.log(
  `src/shared/ui/solar-icons.gen.ts: Solar 아이콘 ${Object.keys(entries).length}종 (총 ${variantCount}개 변형, solid ${SOLID_ICON_KEYS.size}종) 생성 완료`,
);
