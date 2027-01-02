import { useSyncExternalStore } from "react";
import type { AvatarCrew } from "@haekii-studio/ui/assets/avatars";

export type FellowColorScheme = "system" | "light" | "dark";
export type FellowShellLayout = "inset" | "flat";
export type FellowScale = "95" | "100" | "105";
export type FellowArtworkDitherStyle = "bayer" | "halftone" | "palette";
export type FellowMaterial = "solid" | "frost";
export type FellowDepth = "flat" | "raised";

export interface ResolvedSurfacePreset {
  material: FellowMaterial;
  depth: FellowDepth;
  surfaceOpacity: number;
  surfaceOpacityDark: number;
  surfaceBlur: number;
  shadowStrength: number;
}

const SURFACE_PRESETS: Readonly<
  Record<FellowMaterial, Readonly<Record<FellowDepth, ResolvedSurfacePreset>>>
> = {
  solid: {
    flat: {
      material: "solid",
      depth: "flat",
      surfaceOpacity: 100,
      surfaceOpacityDark: 100,
      surfaceBlur: 0,
      shadowStrength: 0,
    },
    raised: {
      material: "solid",
      depth: "raised",
      surfaceOpacity: 100,
      surfaceOpacityDark: 100,
      surfaceBlur: 0,
      shadowStrength: 32,
    },
  },
  frost: {
    flat: {
      material: "frost",
      depth: "flat",
      surfaceOpacity: 84,
      surfaceOpacityDark: 78,
      surfaceBlur: 14,
      shadowStrength: 0,
    },
    raised: {
      material: "frost",
      depth: "raised",
      surfaceOpacity: 84,
      surfaceOpacityDark: 78,
      surfaceBlur: 14,
      shadowStrength: 32,
    },
  },
};

export function resolveSurfacePreset(
  material: FellowMaterial,
  depth: FellowDepth,
): ResolvedSurfacePreset {
  return SURFACE_PRESETS[material][depth];
}

const SURFACE_DEFAULTS = {
  material: "solid" as FellowMaterial,
  depth: "flat" as FellowDepth,
};

interface FellowAppearanceState {
  scheme: FellowColorScheme;
  layout: FellowShellLayout;
  scale: FellowScale;
  material: FellowMaterial;
  depth: FellowDepth;
  crew: AvatarCrew;
  artworkDitherStyle: FellowArtworkDitherStyle;
  artworkShimmer: boolean;
}

const STORAGE_KEYS = {
  scheme: "fellow:hkui:color-scheme",
  layout: "fellow:v2:layout",
  scale: "fellow:hkui:scale",
  material: "fellow:hkui:material",
  depth: "fellow:hkui:depth",
  crew: "fellow:hkui:crew",
  artworkDitherStyle: "fellow:hkui:artwork-dither",
  artworkShimmer: "fellow:hkui:artwork-shimmer",
} as const;

const LEGACY_STORAGE_KEYS = {
  scheme: ["cowork:hkui:color-scheme", "den:hkui:color-scheme"],
  layout: ["cowork:v2:layout", "coop:v2:layout"],
  scale: ["cowork:hkui:scale", "den:hkui:scale"],
  transparency: ["fellow:hkui:transparency", "cowork:hkui:transparency"],
  material: ["cowork:hkui:material", "coop:hkui:material"],
  depthLevel: ["fellow:hkui:depth-level", "cowork:hkui:depth-level"],
  depth: ["cowork:hkui:depth", "coop:hkui:depth"],
  crew: ["cowork:hkui:crew", "coop:hkui:crew"],
  artworkDitherStyle: ["cowork:hkui:artwork-dither", "den:hkui:artwork-dither"],
  artworkShimmer: ["cowork:hkui:artwork-shimmer", "den:hkui:artwork-shimmer"],
} as const;

function readFirstStorage(keys: readonly string[]): string | null {
  for (const k of keys) {
    const value = localStorage.getItem(k);
    if (value !== null) return value;
  }
  return null;
}

function readStorageWithLegacy(
  key: "scheme" | "layout" | "scale" | "crew" | "artworkDitherStyle" | "artworkShimmer",
): string | null {
  const primary = localStorage.getItem(STORAGE_KEYS[key]);
  if (primary !== null) return primary;
  return readFirstStorage(LEGACY_STORAGE_KEYS[key]);
}

function parseDitherStyle(raw: string | null): FellowArtworkDitherStyle | null {
  if (raw === "bayer" || raw === "halftone" || raw === "palette") return raw;
  return null;
}

function readInitialMaterial(): FellowMaterial {
  const current = localStorage.getItem(STORAGE_KEYS.material);
  if (current === "solid" || current === "frost") return current;
  if (current === "glass") return "frost";

  const legacyTransparency = readFirstStorage(LEGACY_STORAGE_KEYS.transparency);
  if (legacyTransparency === "frosted") return "frost";
  if (legacyTransparency === "solid") return "solid";

  for (const key of LEGACY_STORAGE_KEYS.material) {
    const legacyMaterial = localStorage.getItem(key);
    if (legacyMaterial === "frost" || legacyMaterial === "glass") return "frost";
    if (legacyMaterial === "solid") return "solid";
  }

  return SURFACE_DEFAULTS.material;
}

function readInitialDepth(): FellowDepth {
  const current = localStorage.getItem(STORAGE_KEYS.depth);
  if (current === "flat" || current === "raised") return current;

  const legacyDepthLevel = readFirstStorage(LEGACY_STORAGE_KEYS.depthLevel);
  if (legacyDepthLevel === "soft" || legacyDepthLevel === "deep") return "raised";
  if (legacyDepthLevel === "flat") return "flat";

  for (const key of LEGACY_STORAGE_KEYS.depth) {
    const legacyDepth = localStorage.getItem(key);
    if (legacyDepth === "raised") return "raised";
    if (legacyDepth === "flat") return "flat";
  }

  return SURFACE_DEFAULTS.depth;
}

function readInitialState(): FellowAppearanceState {
  const rawScheme = readStorageWithLegacy("scheme");
  const rawLayout = readStorageWithLegacy("layout");
  const rawScale = readStorageWithLegacy("scale");
  const rawCrew = readStorageWithLegacy("crew");
  const queryDither = parseDitherStyle(new URLSearchParams(window.location.search).get("dither"));
  if (queryDither) {
    localStorage.setItem(STORAGE_KEYS.artworkDitherStyle, queryDither);
  }
  const rawDither = queryDither ?? parseDitherStyle(readStorageWithLegacy("artworkDitherStyle"));
  const rawShimmer = readStorageWithLegacy("artworkShimmer");

  return {
    scheme: rawScheme === "light" || rawScheme === "dark" ? rawScheme : "system",
    layout: rawLayout === "flat" || rawLayout === "split" ? "flat" : "inset",
    scale: rawScale === "95" || rawScale === "105" ? rawScale : "100",
    material: readInitialMaterial(),
    depth: readInitialDepth(),
    crew: rawCrew === "glyph" ? "glyph" : "bite",
    artworkDitherStyle: rawDither ?? "bayer",
    artworkShimmer: rawShimmer !== "0",
  };
}

let currentState: FellowAppearanceState = readInitialState();
let themeColorListenersBound = false;
const listeners = new Set<() => void>();

function normalizeCssColorToHex(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "transparent" || trimmed === "rgba(0, 0, 0, 0)") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#000000";
  ctx.fillStyle = trimmed;
  const normalized = ctx.fillStyle;
  if (typeof normalized === "string" && /^#[0-9a-f]{6}$/i.test(normalized)) {
    return normalized;
  }
  ctx.fillRect(0, 0, 1, 1);
  const data = ctx.getImageData(0, 0, 1, 1).data;
  if (data[3] === 0) return null;
  const toHex = (value: number) => value.toString(16).padStart(2, "0");
  return `#${toHex(data[0] ?? 0)}${toHex(data[1] ?? 0)}${toHex(data[2] ?? 0)}`;
}

/**
 * 현재 계산된 body 배경색을 읽어 `<meta name="theme-color">`에 동기화합니다.
 * 모바일·데스크톱과 라이트·다크 표면색을 하드코딩 없이 그대로 반영합니다.
 */
export function syncThemeColorMeta(): void {
  if (typeof document === "undefined" || !document.body) return;
  const computed = window.getComputedStyle(document.body).backgroundColor;
  const hex = normalizeCssColorToHex(computed);
  if (!hex) return;
  let meta = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  meta.content = hex;
}

function scheduleSyncThemeColorMeta(): void {
  if (typeof window === "undefined") return;
  window.requestAnimationFrame(() => {
    syncThemeColorMeta();
  });
}

function bindThemeColorMediaListeners(): void {
  if (themeColorListenersBound || typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return;
  }
  themeColorListenersBound = true;
  const handleMediaChange = () => scheduleSyncThemeColorMeta();
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", handleMediaChange);
  window.matchMedia("(max-width: 767px)").addEventListener("change", handleMediaChange);
}

function applyDomAttributes(state: FellowAppearanceState): void {
  const root = document.documentElement;
  const preset = resolveSurfacePreset(state.material, state.depth);
  root.setAttribute("data-hkui-theme", "neutral");
  root.setAttribute("data-fellow-layout", state.layout);
  root.setAttribute("data-hkui-material", preset.material);
  root.setAttribute("data-hkui-depth", preset.depth);

  root.style.setProperty("--hkui-thm-shadow-strength", `${preset.shadowStrength}%`);
  root.style.setProperty("--fellow-surface-opacity", `${preset.surfaceOpacity}%`);
  root.style.setProperty("--fellow-surface-opacity-dark", `${preset.surfaceOpacityDark}%`);
  root.style.setProperty("--fellow-surface-blur", `${preset.surfaceBlur}px`);

  if (state.scheme === "system") {
    root.removeAttribute("data-hkui-color-scheme");
  } else {
    root.setAttribute("data-hkui-color-scheme", state.scheme);
  }

  if (state.scale === "100") {
    root.removeAttribute("data-hkui-scale");
  } else {
    root.setAttribute("data-hkui-scale", state.scale);
  }

  scheduleSyncThemeColorMeta();
}

function updateState(patch: Partial<FellowAppearanceState>): void {
  currentState = { ...currentState, ...patch };
  localStorage.setItem(STORAGE_KEYS.scheme, currentState.scheme);
  localStorage.setItem(STORAGE_KEYS.layout, currentState.layout);
  localStorage.setItem(STORAGE_KEYS.scale, currentState.scale);
  localStorage.setItem(STORAGE_KEYS.material, currentState.material);
  localStorage.setItem(STORAGE_KEYS.depth, currentState.depth);
  localStorage.setItem(STORAGE_KEYS.crew, currentState.crew);
  localStorage.setItem(STORAGE_KEYS.artworkDitherStyle, currentState.artworkDitherStyle);
  localStorage.setItem(STORAGE_KEYS.artworkShimmer, currentState.artworkShimmer ? "1" : "0");
  applyDomAttributes(currentState);
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): FellowAppearanceState {
  return currentState;
}

export function initThemeOnBoot(): void {
  currentState = readInitialState();
  bindThemeColorMediaListeners();
  applyDomAttributes(currentState);
}

export function useFellowTheme() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  return {
    ...state,
    setScheme: (scheme: FellowColorScheme) => updateState({ scheme }),
    setLayout: (layout: FellowShellLayout) => updateState({ layout }),
    setScale: (scale: FellowScale) => updateState({ scale }),
    setMaterial: (material: FellowMaterial) => updateState({ material }),
    setDepth: (depth: FellowDepth) => updateState({ depth }),
    resetSurfaceEffects: () => updateState({ ...SURFACE_DEFAULTS }),
    setCrew: (crew: AvatarCrew) => updateState({ crew }),
    setArtworkDitherStyle: (artworkDitherStyle: FellowArtworkDitherStyle) =>
      updateState({ artworkDitherStyle }),
    setArtworkShimmer: (artworkShimmer: boolean) => updateState({ artworkShimmer }),
  };
}
