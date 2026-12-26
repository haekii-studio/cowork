import { useSyncExternalStore } from "react";
import type { AvatarCrew } from "@haekii-studio/ui/assets/avatars";

export type CoworkColorScheme = "system" | "light" | "dark";
export type CoworkShellLayout = "inset" | "split";
export type CoworkScale = "95" | "100" | "105";
export type CoworkArtworkDitherStyle = "bayer" | "halftone" | "palette";
export type CoworkMaterial = "solid" | "frost" | "glass";
export type CoworkDepth = "flat" | "raised";

export const MATERIAL_DEFAULTS: Readonly<Record<CoworkMaterial, { opacity: number; blur: number }>> = {
  solid: { opacity: 100, blur: 0 },
  frost: { opacity: 84, blur: 14 },
  glass: { opacity: 74, blur: 22 },
};

const SURFACE_DEFAULTS = {
  material: "solid" as CoworkMaterial,
  depth: "flat" as CoworkDepth,
  surfaceOpacity: 84,
  surfaceBlur: 14,
  shadowStrength: 32,
};

interface CoworkAppearanceState {
  scheme: CoworkColorScheme;
  layout: CoworkShellLayout;
  scale: CoworkScale;
  material: CoworkMaterial;
  depth: CoworkDepth;
  surfaceOpacity: number;
  surfaceBlur: number;
  shadowStrength: number;
  crew: AvatarCrew;
  artworkDitherStyle: CoworkArtworkDitherStyle;
  artworkShimmer: boolean;
}

const STORAGE_KEYS = {
  scheme: "cowork:hkui:color-scheme",
  layout: "cowork:v2:layout",
  scale: "cowork:hkui:scale",
  material: "cowork:hkui:material",
  depth: "cowork:hkui:depth",
  surfaceOpacity: "cowork:hkui:surface-opacity",
  surfaceBlur: "cowork:hkui:surface-blur",
  shadowStrength: "cowork:hkui:shadow-strength",
  crew: "cowork:hkui:crew",
  artworkDitherStyle: "cowork:hkui:artwork-dither",
  artworkShimmer: "cowork:hkui:artwork-shimmer",
} as const;

const LEGACY_STORAGE_KEYS: Readonly<Record<keyof typeof STORAGE_KEYS, string>> = {
  scheme: "den:hkui:color-scheme",
  layout: "coop:v2:layout",
  scale: "den:hkui:scale",
  material: "coop:hkui:material",
  depth: "coop:hkui:depth",
  surfaceOpacity: "coop:hkui:surface-opacity",
  surfaceBlur: "coop:hkui:surface-blur",
  shadowStrength: "coop:hkui:shadow-strength",
  crew: "coop:hkui:crew",
  artworkDitherStyle: "den:hkui:artwork-dither",
  artworkShimmer: "den:hkui:artwork-shimmer",
};

function readStorageWithLegacy(key: keyof typeof STORAGE_KEYS): string | null {
  const primary = localStorage.getItem(STORAGE_KEYS[key]);
  if (primary !== null) return primary;
  return localStorage.getItem(LEGACY_STORAGE_KEYS[key]);
}

function parseDitherStyle(raw: string | null): CoworkArtworkDitherStyle | null {
  if (raw === "bayer" || raw === "halftone" || raw === "palette") return raw;
  return null;
}

function clampInt(raw: string | number | null, min: number, max: number, fallback: number): number {
  const num = typeof raw === "number" ? raw : raw === null ? Number.NaN : Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(Math.min(max, Math.max(min, num)));
}

function parseMaterial(raw: string | null): CoworkMaterial {
  if (raw === "frost" || raw === "glass") return raw;
  return "solid";
}

function parseDepth(raw: string | null): CoworkDepth {
  return raw === "raised" ? "raised" : "flat";
}

function readInitialState(): CoworkAppearanceState {
  const rawScheme = readStorageWithLegacy("scheme");
  const rawLayout = readStorageWithLegacy("layout");
  const rawScale = readStorageWithLegacy("scale");
  const rawMaterial = readStorageWithLegacy("material");
  const rawDepth = readStorageWithLegacy("depth");
  const rawOpacity = readStorageWithLegacy("surfaceOpacity");
  const rawBlur = readStorageWithLegacy("surfaceBlur");
  const rawShadow = readStorageWithLegacy("shadowStrength");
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
    material: parseMaterial(rawMaterial),
    depth: parseDepth(rawDepth),
    surfaceOpacity: clampInt(rawOpacity, 50, 96, SURFACE_DEFAULTS.surfaceOpacity),
    surfaceBlur: clampInt(rawBlur, 0, 32, SURFACE_DEFAULTS.surfaceBlur),
    shadowStrength: clampInt(rawShadow, 0, 80, SURFACE_DEFAULTS.shadowStrength),
    crew: rawCrew === "glyph" ? "glyph" : "bite",
    artworkDitherStyle: rawDither ?? "bayer",
    artworkShimmer: rawShimmer !== "0",
  };
}

let currentState: CoworkAppearanceState = readInitialState();
const listeners = new Set<() => void>();

function applyDomAttributes(state: CoworkAppearanceState): void {
  const root = document.documentElement;
  root.setAttribute("data-hkui-theme", "neutral");
  root.setAttribute("data-cowork-layout", state.layout);
  root.setAttribute("data-hkui-material", state.material);
  root.setAttribute("data-hkui-depth", state.depth);

  const darkOffset = state.material === "glass" ? 12 : 6;
  root.style.setProperty("--hkui-thm-glass-opacity", `${state.surfaceOpacity}%`);
  root.style.setProperty("--hkui-thm-shadow-strength", `${state.shadowStrength}%`);
  root.style.setProperty("--cowork-surface-opacity", `${state.surfaceOpacity}%`);
  root.style.setProperty(
    "--cowork-surface-opacity-dark",
    `${Math.max(38, state.surfaceOpacity - darkOffset)}%`,
  );
  root.style.setProperty("--cowork-surface-blur", `${state.surfaceBlur}px`);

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
  localStorage.setItem(STORAGE_KEYS.material, currentState.material);
  localStorage.setItem(STORAGE_KEYS.depth, currentState.depth);
  localStorage.setItem(STORAGE_KEYS.surfaceOpacity, String(currentState.surfaceOpacity));
  localStorage.setItem(STORAGE_KEYS.surfaceBlur, String(currentState.surfaceBlur));
  localStorage.setItem(STORAGE_KEYS.shadowStrength, String(currentState.shadowStrength));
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
    setMaterial: (material: CoworkMaterial) => {
      if (material === "frost" || material === "glass") {
        const nextOpacity =
          currentState.surfaceOpacity === MATERIAL_DEFAULTS.frost.opacity ||
          currentState.surfaceOpacity === MATERIAL_DEFAULTS.glass.opacity
            ? MATERIAL_DEFAULTS[material].opacity
            : currentState.surfaceOpacity;
        const nextBlur =
          currentState.surfaceBlur === MATERIAL_DEFAULTS.frost.blur ||
          currentState.surfaceBlur === MATERIAL_DEFAULTS.glass.blur
            ? MATERIAL_DEFAULTS[material].blur
            : currentState.surfaceBlur;
        updateState({ material, surfaceOpacity: nextOpacity, surfaceBlur: nextBlur });
        return;
      }
      updateState({ material });
    },
    setDepth: (depth: CoworkDepth) => updateState({ depth }),
    setSurfaceOpacity: (value: number) =>
      updateState({ surfaceOpacity: clampInt(value, 50, 96, SURFACE_DEFAULTS.surfaceOpacity) }),
    setSurfaceBlur: (value: number) =>
      updateState({ surfaceBlur: clampInt(value, 0, 32, SURFACE_DEFAULTS.surfaceBlur) }),
    setShadowStrength: (value: number) =>
      updateState({ shadowStrength: clampInt(value, 0, 80, SURFACE_DEFAULTS.shadowStrength) }),
    resetSurfaceEffects: () => updateState({ ...SURFACE_DEFAULTS }),
    setCrew: (crew: AvatarCrew) => updateState({ crew }),
    setArtworkDitherStyle: (artworkDitherStyle: CoworkArtworkDitherStyle) =>
      updateState({ artworkDitherStyle }),
    setArtworkShimmer: (artworkShimmer: boolean) => updateState({ artworkShimmer }),
  };
}
