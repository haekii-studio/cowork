import { useSyncExternalStore } from "react";
import type { AvatarCrew } from "@haekii-studio/ui/assets/avatars";

export type DenColorScheme = "system" | "light" | "dark";
export type DenShellLayout = "inset" | "split";
export type DenScale = "95" | "100" | "105";
export type DenArtworkDitherStyle = "bayer" | "halftone" | "palette";
export type DenMaterial = "solid" | "frost" | "glass";
export type DenDepth = "flat" | "raised";

export const MATERIAL_DEFAULTS: Readonly<Record<DenMaterial, { opacity: number; blur: number }>> = {
  solid: { opacity: 100, blur: 0 },
  frost: { opacity: 84, blur: 14 },
  glass: { opacity: 74, blur: 22 },
};

const SURFACE_DEFAULTS = {
  material: "solid" as DenMaterial,
  depth: "flat" as DenDepth,
  surfaceOpacity: 84,
  surfaceBlur: 14,
  shadowStrength: 32,
};

interface DenAppearanceState {
  scheme: DenColorScheme;
  layout: DenShellLayout;
  scale: DenScale;
  material: DenMaterial;
  depth: DenDepth;
  surfaceOpacity: number;
  surfaceBlur: number;
  shadowStrength: number;
  crew: AvatarCrew;
  artworkDitherStyle: DenArtworkDitherStyle;
  artworkShimmer: boolean;
}

const STORAGE_KEYS = {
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
} as const;

function parseDitherStyle(raw: string | null): DenArtworkDitherStyle | null {
  if (raw === "bayer" || raw === "halftone" || raw === "palette") return raw;
  return null;
}

function clampInt(raw: string | number | null, min: number, max: number, fallback: number): number {
  const num = typeof raw === "number" ? raw : raw === null ? Number.NaN : Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(Math.min(max, Math.max(min, num)));
}

function parseMaterial(raw: string | null): DenMaterial {
  if (raw === "frost" || raw === "glass") return raw;
  return "solid";
}

function parseDepth(raw: string | null): DenDepth {
  return raw === "raised" ? "raised" : "flat";
}

function readInitialState(): DenAppearanceState {
  const rawScheme = localStorage.getItem(STORAGE_KEYS.scheme);
  const rawLayout = localStorage.getItem(STORAGE_KEYS.layout);
  const rawScale = localStorage.getItem(STORAGE_KEYS.scale);
  const rawMaterial = localStorage.getItem(STORAGE_KEYS.material);
  const rawDepth = localStorage.getItem(STORAGE_KEYS.depth);
  const rawOpacity = localStorage.getItem(STORAGE_KEYS.surfaceOpacity);
  const rawBlur = localStorage.getItem(STORAGE_KEYS.surfaceBlur);
  const rawShadow = localStorage.getItem(STORAGE_KEYS.shadowStrength);
  const rawCrew = localStorage.getItem(STORAGE_KEYS.crew);
  const queryDither = parseDitherStyle(new URLSearchParams(window.location.search).get("dither"));
  if (queryDither) {
    localStorage.setItem(STORAGE_KEYS.artworkDitherStyle, queryDither);
  }
  const rawDither = queryDither ?? parseDitherStyle(localStorage.getItem(STORAGE_KEYS.artworkDitherStyle));
  const rawShimmer = localStorage.getItem(STORAGE_KEYS.artworkShimmer);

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

let currentState: DenAppearanceState = readInitialState();
const listeners = new Set<() => void>();

function applyDomAttributes(state: DenAppearanceState): void {
  const root = document.documentElement;
  root.setAttribute("data-hkui-theme", "neutral");
  root.setAttribute("data-den-layout", state.layout);
  root.setAttribute("data-hkui-material", state.material);
  root.setAttribute("data-hkui-depth", state.depth);

  const darkOffset = state.material === "glass" ? 12 : 6;
  root.style.setProperty("--hkui-thm-glass-opacity", `${state.surfaceOpacity}%`);
  root.style.setProperty("--hkui-thm-shadow-strength", `${state.shadowStrength}%`);
  root.style.setProperty("--coop-surface-opacity", `${state.surfaceOpacity}%`);
  root.style.setProperty(
    "--coop-surface-opacity-dark",
    `${Math.max(38, state.surfaceOpacity - darkOffset)}%`,
  );
  root.style.setProperty("--coop-surface-blur", `${state.surfaceBlur}px`);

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

function updateState(patch: Partial<DenAppearanceState>): void {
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

function getSnapshot(): DenAppearanceState {
  return currentState;
}

export function initThemeOnBoot(): void {
  currentState = readInitialState();
  applyDomAttributes(currentState);
}

export function useDenTheme() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  return {
    ...state,
    setScheme: (scheme: DenColorScheme) => updateState({ scheme }),
    setLayout: (layout: DenShellLayout) => updateState({ layout }),
    setScale: (scale: DenScale) => updateState({ scale }),
    setMaterial: (material: DenMaterial) => {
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
    setDepth: (depth: DenDepth) => updateState({ depth }),
    setSurfaceOpacity: (value: number) =>
      updateState({ surfaceOpacity: clampInt(value, 50, 96, SURFACE_DEFAULTS.surfaceOpacity) }),
    setSurfaceBlur: (value: number) =>
      updateState({ surfaceBlur: clampInt(value, 0, 32, SURFACE_DEFAULTS.surfaceBlur) }),
    setShadowStrength: (value: number) =>
      updateState({ shadowStrength: clampInt(value, 0, 80, SURFACE_DEFAULTS.shadowStrength) }),
    resetSurfaceEffects: () => updateState({ ...SURFACE_DEFAULTS }),
    setCrew: (crew: AvatarCrew) => updateState({ crew }),
    setArtworkDitherStyle: (artworkDitherStyle: DenArtworkDitherStyle) =>
      updateState({ artworkDitherStyle }),
    setArtworkShimmer: (artworkShimmer: boolean) => updateState({ artworkShimmer }),
  };
}
