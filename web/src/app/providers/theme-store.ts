import { useSyncExternalStore } from "react";
import type { AvatarPresetStyle } from "@haekii-studio/ui/assets/avatars";

export type DenColorScheme = "system" | "light" | "dark";
export type DenShellLayout = "inset" | "split";
export type DenScale = "95" | "100" | "105";

interface DenAppearanceState {
  scheme: DenColorScheme;
  layout: DenShellLayout;
  scale: DenScale;
  avatarStyle: AvatarPresetStyle;
  artworkShimmer: boolean;
}

const STORAGE_KEYS = {
  scheme: "den:hkui:color-scheme",
  layout: "den:shell:layout",
  scale: "den:hkui:scale",
  avatarStyle: "den:hkui:avatar-style",
  artworkShimmer: "den:hkui:artwork-shimmer",
} as const;

function readInitialState(): DenAppearanceState {
  const rawScheme = localStorage.getItem(STORAGE_KEYS.scheme);
  const rawLayout = localStorage.getItem(STORAGE_KEYS.layout);
  const rawScale = localStorage.getItem(STORAGE_KEYS.scale);
  const rawAvatar = localStorage.getItem(STORAGE_KEYS.avatarStyle);
  const rawShimmer = localStorage.getItem(STORAGE_KEYS.artworkShimmer);

  return {
    scheme: rawScheme === "light" || rawScheme === "dark" ? rawScheme : "system",
    layout: rawLayout === "split" ? "split" : "inset",
    scale: rawScale === "95" || rawScale === "105" ? rawScale : "100",
    avatarStyle: rawAvatar === "pastel" || rawAvatar === "tile" ? rawAvatar : "aura",
    artworkShimmer: rawShimmer !== "0",
  };
}

let currentState: DenAppearanceState = readInitialState();
const listeners = new Set<() => void>();

function applyDomAttributes(state: DenAppearanceState): void {
  const root = document.documentElement;
  root.setAttribute("data-hkui-theme", "soft");
  root.setAttribute("data-den-layout", state.layout);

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
  localStorage.setItem(STORAGE_KEYS.avatarStyle, currentState.avatarStyle);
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
    setAvatarStyle: (avatarStyle: AvatarPresetStyle) => updateState({ avatarStyle }),
    setArtworkShimmer: (artworkShimmer: boolean) => updateState({ artworkShimmer }),
  };
}
