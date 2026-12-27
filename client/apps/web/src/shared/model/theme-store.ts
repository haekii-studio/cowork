import { useSyncExternalStore } from "react";
import type { AvatarCrew } from "@haekii-studio/ui/assets/avatars";

export type CoworkColorScheme = "system" | "light" | "dark";
export type CoworkShellLayout = "inset" | "split";
export type CoworkScale = "95" | "100" | "105";
export type CoworkArtworkDitherStyle = "bayer" | "halftone" | "palette";
export type CoworkTransparency = "solid" | "frosted";
export type CoworkDepthLevel = "flat" | "soft" | "deep";

export interface ResolvedSurfacePreset {
  material: "solid" | "frost" | "glass";
  depth: "flat" | "raised";
  surfaceOpacity: number;
  surfaceOpacityDark: number;
  surfaceBlur: number;
  shadowStrength: number;
}

const SURFACE_PRESETS: Readonly<
  Record<CoworkTransparency, Readonly<Record<CoworkDepthLevel, ResolvedSurfacePreset>>>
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
    soft: {
      material: "solid",
      depth: "raised",
      surfaceOpacity: 100,
      surfaceOpacityDark: 100,
      surfaceBlur: 0,
      shadowStrength: 28,
    },
    deep: {
      material: "solid",
      depth: "raised",
      surfaceOpacity: 100,
      surfaceOpacityDark: 100,
      surfaceBlur: 0,
      shadowStrength: 64,
    },
  },
  frosted: {
    flat: {
      material: "frost",
      depth: "flat",
      surfaceOpacity: 84,
      surfaceOpacityDark: 78,
      surfaceBlur: 14,
      shadowStrength: 0,
    },
    soft: {
      material: "frost",
      depth: "raised",
      surfaceOpacity: 82,
      surfaceOpacityDark: 76,
      surfaceBlur: 16,
      shadowStrength: 28,
    },
    deep: {
      material: "glass",
      depth: "raised",
      surfaceOpacity: 76,
      surfaceOpacityDark: 64,
      surfaceBlur: 20,
      shadowStrength: 56,
    },
  },
};

export function resolveSurfacePreset(
  transparency: CoworkTransparency,
  depthLevel: CoworkDepthLevel,
): ResolvedSurfacePreset {
  return SURFACE_PRESETS[transparency][depthLevel];
}

const SURFACE_DEFAULTS = {
  transparency: "solid" as CoworkTransparency,
  depthLevel: "flat" as CoworkDepthLevel,
};

interface CoworkAppearanceState {
  scheme: CoworkColorScheme;
  layout: CoworkShellLayout;
  scale: CoworkScale;
  transparency: CoworkTransparency;
  depthLevel: CoworkDepthLevel;
  crew: AvatarCrew;
  artworkDitherStyle: CoworkArtworkDitherStyle;
  artworkShimmer: boolean;
}

const STORAGE_KEYS = {
  scheme: "cowork:hkui:color-scheme",
  layout: "cowork:v2:layout",
  scale: "cowork:hkui:scale",
  transparency: "cowork:hkui:transparency",
  depthLevel: "cowork:hkui:depth-level",
  crew: "cowork:hkui:crew",
  artworkDitherStyle: "cowork:hkui:artwork-dither",
  artworkShimmer: "cowork:hkui:artwork-shimmer",
} as const;

const LEGACY_STORAGE_KEYS = {
  scheme: "den:hkui:color-scheme",
  layout: "coop:v2:layout",
  scale: "den:hkui:scale",
  material: ["cowork:hkui:material", "coop:hkui:material"],
  depth: ["cowork:hkui:depth", "coop:hkui:depth"],
  shadowStrength: ["cowork:hkui:shadow-strength", "coop:hkui:shadow-strength"],
  crew: "coop:hkui:crew",
  artworkDitherStyle: "den:hkui:artwork-dither",
  artworkShimmer: "den:hkui:artwork-shimmer",
} as const;

function readStorageWithLegacy(
  key: "scheme" | "layout" | "scale" | "crew" | "artworkDitherStyle" | "artworkShimmer",
): string | null {
  const primary = localStorage.getItem(STORAGE_KEYS[key]);
  if (primary !== null) return primary;
  return localStorage.getItem(LEGACY_STORAGE_KEYS[key]);
}

function readFirstStorage(keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = localStorage.getItem(key);
    if (value !== null) return value;
  }
  return null;
}

function parseDitherStyle(raw: string | null): CoworkArtworkDitherStyle | null {
  if (raw === "bayer" || raw === "halftone" || raw === "palette") return raw;
  return null;
}

function readInitialTransparency(): CoworkTransparency {
  const current = localStorage.getItem(STORAGE_KEYS.transparency);
  if (current === "solid" || current === "frosted") return current;
  const legacyMaterial = readFirstStorage(LEGACY_STORAGE_KEYS.material);
  if (legacyMaterial === "frost" || legacyMaterial === "glass") return "frosted";
  return SURFACE_DEFAULTS.transparency;
}

function readInitialDepthLevel(): CoworkDepthLevel {
  const current = localStorage.getItem(STORAGE_KEYS.depthLevel);
  if (current === "flat" || current === "soft" || current === "deep") return current;
  const legacyDepth = readFirstStorage(LEGACY_STORAGE_KEYS.depth);
  if (legacyDepth !== "raised") return SURFACE_DEFAULTS.depthLevel;
  const legacyMaterial = readFirstStorage(LEGACY_STORAGE_KEYS.material);
  const legacyShadow = Number(readFirstStorage(LEGACY_STORAGE_KEYS.shadowStrength));
  if (legacyMaterial === "glass" || (Number.isFinite(legacyShadow) && legacyShadow >= 40)) {
    return "deep";
  }
  return "soft";
}

function readInitialState(): CoworkAppearanceState {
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
    layout: rawLayout === "inset" ? "inset" : "split",
    scale: rawScale === "95" || rawScale === "105" ? rawScale : "100",
    transparency: readInitialTransparency(),
    depthLevel: readInitialDepthLevel(),
    crew: rawCrew === "glyph" ? "glyph" : "bite",
    artworkDitherStyle: rawDither ?? "bayer",
    artworkShimmer: rawShimmer !== "0",
  };
}

let currentState: CoworkAppearanceState = readInitialState();
const listeners = new Set<() => void>();

function applyDomAttributes(state: CoworkAppearanceState): void {
  const root = document.documentElement;
  const preset = resolveSurfacePreset(state.transparency, state.depthLevel);
  root.setAttribute("data-hkui-theme", "neutral");
  root.setAttribute("data-cowork-layout", state.layout);
  root.setAttribute("data-hkui-material", preset.material);
  root.setAttribute("data-hkui-depth", preset.depth);

  root.style.setProperty("--hkui-thm-glass-opacity", `${preset.surfaceOpacity}%`);
  root.style.setProperty("--hkui-thm-shadow-strength", `${preset.shadowStrength}%`);
  root.style.setProperty("--cowork-surface-opacity", `${preset.surfaceOpacity}%`);
  root.style.setProperty("--cowork-surface-opacity-dark", `${preset.surfaceOpacityDark}%`);
  root.style.setProperty("--cowork-surface-blur", `${preset.surfaceBlur}px`);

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
}

function updateState(patch: Partial<CoworkAppearanceState>): void {
  currentState = { ...currentState, ...patch };
  localStorage.setItem(STORAGE_KEYS.scheme, currentState.scheme);
  localStorage.setItem(STORAGE_KEYS.layout, currentState.layout);
  localStorage.setItem(STORAGE_KEYS.scale, currentState.scale);
  localStorage.setItem(STORAGE_KEYS.transparency, currentState.transparency);
  localStorage.setItem(STORAGE_KEYS.depthLevel, currentState.depthLevel);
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

function getSnapshot(): CoworkAppearanceState {
  return currentState;
}

export function initThemeOnBoot(): void {
  currentState = readInitialState();
  applyDomAttributes(currentState);
}

export function useCoworkTheme() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  return {
    ...state,
    setScheme: (scheme: CoworkColorScheme) => updateState({ scheme }),
    setLayout: (layout: CoworkShellLayout) => updateState({ layout }),
    setScale: (scale: CoworkScale) => updateState({ scale }),
    setTransparency: (transparency: CoworkTransparency) => updateState({ transparency }),
    setDepthLevel: (depthLevel: CoworkDepthLevel) => updateState({ depthLevel }),
    resetSurfaceEffects: () => updateState({ ...SURFACE_DEFAULTS }),
    setCrew: (crew: AvatarCrew) => updateState({ crew }),
    setArtworkDitherStyle: (artworkDitherStyle: CoworkArtworkDitherStyle) =>
      updateState({ artworkDitherStyle }),
    setArtworkShimmer: (artworkShimmer: boolean) => updateState({ artworkShimmer }),
  };
}
