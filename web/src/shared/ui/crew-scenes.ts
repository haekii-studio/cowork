import type { CrewId } from "@haekii-studio/ui/assets/crews";
import type { EmptyStateLineKind, SceneKind } from "@haekii-studio/ui/assets/empty-state";

import biteDone from "@haekii-studio/ui/assets/crews/bite/3d/scenes/done.webp";
import biteEmpty from "@haekii-studio/ui/assets/crews/bite/3d/scenes/empty.webp";
import biteError from "@haekii-studio/ui/assets/crews/bite/3d/scenes/error.webp";
import biteNotFound from "@haekii-studio/ui/assets/crews/bite/3d/scenes/not-found.webp";
import biteSearch from "@haekii-studio/ui/assets/crews/bite/3d/scenes/search.webp";
import biteUnselected from "@haekii-studio/ui/assets/crews/bite/3d/scenes/unselected.webp";
import biteWelcome from "@haekii-studio/ui/assets/crews/bite/3d/scenes/welcome.webp";

import glyphDone from "@haekii-studio/ui/assets/crews/glyph/3d/scenes/done.webp";
import glyphEmpty from "@haekii-studio/ui/assets/crews/glyph/3d/scenes/empty.webp";
import glyphError from "@haekii-studio/ui/assets/crews/glyph/3d/scenes/error.webp";
import glyphNotFound from "@haekii-studio/ui/assets/crews/glyph/3d/scenes/not-found.webp";
import glyphSearch from "@haekii-studio/ui/assets/crews/glyph/3d/scenes/search.webp";
import glyphUnselected from "@haekii-studio/ui/assets/crews/glyph/3d/scenes/unselected.webp";
import glyphWelcome from "@haekii-studio/ui/assets/crews/glyph/3d/scenes/welcome.webp";

export const CREW_SCENE_3D_SRCS: Readonly<Record<CrewId, Readonly<Record<SceneKind, string>>>> = {
  bite: {
    empty: biteEmpty,
    search: biteSearch,
    "not-found": biteNotFound,
    error: biteError,
    unselected: biteUnselected,
    welcome: biteWelcome,
    done: biteDone,
  },
  glyph: {
    empty: glyphEmpty,
    search: glyphSearch,
    "not-found": glyphNotFound,
    error: glyphError,
    unselected: glyphUnselected,
    welcome: glyphWelcome,
    done: glyphDone,
  },
};

export function mapToSceneKind(kind: EmptyStateLineKind | "welcome" | "done"): SceneKind | null {
  switch (kind) {
    case "empty":
    case "search":
    case "not-found":
    case "error":
    case "unselected":
    case "welcome":
    case "done":
      return kind;
    case "all-done":
      return "done";
    case "no-access":
    case "offline":
      return null;
  }
}

export function resolveCrewScene3d(
  crew: CrewId,
  kind: EmptyStateLineKind | "welcome" | "done",
): string | null {
  const mapped = mapToSceneKind(kind);
  return mapped ? CREW_SCENE_3D_SRCS[crew][mapped] : null;
}

export function resolveLineFallbackKind(
  kind: EmptyStateLineKind | "welcome" | "done",
): EmptyStateLineKind {
  if (kind === "welcome") return "empty";
  if (kind === "done") return "all-done";
  return kind;
}
