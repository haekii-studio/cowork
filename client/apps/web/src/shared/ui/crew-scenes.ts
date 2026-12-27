import type { CrewId } from "@haekii-studio/ui/assets/crews";
import type { SceneKind } from "@haekii-studio/ui/assets/empty-state";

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

export type CoworkEmptyStateKind = SceneKind | "all-done" | "no-access" | "offline";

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

export function mapToSceneKind(kind: CoworkEmptyStateKind): SceneKind {
  switch (kind) {
    case "all-done":
      return "done";
    case "no-access":
    case "offline":
      return "error";
    default:
      return kind;
  }
}

export function resolveCrewScene3d(crew: CrewId, kind: CoworkEmptyStateKind): string {
  return CREW_SCENE_3D_SRCS[crew][mapToSceneKind(kind)];
}
