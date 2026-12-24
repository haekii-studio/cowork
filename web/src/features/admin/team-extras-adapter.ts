import type { TeamView } from "@/shared/api/types";
import type { IconName } from "@/shared/ui/icon";

export interface TeamColorSwatch {
  id: string;
  label: string;
  solid: string;
  bg: string;
  fg: string;
}

/**
 * Stitch V2 AdminTeamEdit.html 8색 팀 컬러 팔레트 (1:1 동기화).
 */
export const TEAM_COLOR_SWATCHES: readonly TeamColorSwatch[] = [
  { id: "ink", label: "잉크", solid: "#14161B", bg: "#F0F0F2", fg: "#14161B" },
  { id: "violet", label: "바이올렛", solid: "#7C5CE7", bg: "#F3F0FF", fg: "#5B3FD1" },
  { id: "rose", label: "로즈", solid: "#E11D48", bg: "#FFF1F2", fg: "#BE123C" },
  { id: "teal", label: "틸", solid: "#0D9488", bg: "#F0FDFA", fg: "#0F766E" },
  { id: "blue", label: "블루", solid: "#2563EB", bg: "#EFF6FF", fg: "#1D4ED8" },
  { id: "amber", label: "앰버", solid: "#D97706", bg: "#FEF6E7", fg: "#A15C07" },
  { id: "green", label: "그린", solid: "#16A34A", bg: "#ECFDF3", fg: "#157347" },
  { id: "orange", label: "오렌지", solid: "#EA580C", bg: "#FFF4ED", fg: "#C2410C" },
];

/**
 * Stitch V2 Linear/hilos 스타일 컬러·아이콘 피커 6×3 Solar 아이콘 목록.
 */
export const TEAM_PICKER_ICONS: readonly IconName[] = [
  "layers",
  "sparkles",
  "server",
  "cat",
  "bot",
  "wand",
  "star",
  "globe",
  "database",
  "buildings",
  "shield",
  "shield-lock",
  "chat",
  "letter",
  "users",
  "smile",
  "bell",
  "filter",
];

export interface TeamExtras {
  colorHex: string;
  icon: IconName | null;
}

export interface TeamQuickTemplate {
  name: string;
  slug: string;
  description: string;
  colorHex: string;
  icon: IconName;
}

/**
 * 빈 상태(4-T0 / 4-T0M) 하단 빠른 시작 팀 템플릿.
 */
export const TEAM_QUICK_TEMPLATES: readonly TeamQuickTemplate[] = [
  {
    name: "제품팀",
    slug: "product",
    description: "제품 기획과 로드맵",
    colorHex: "#7C5CE7",
    icon: "layers",
  },
  {
    name: "개발팀",
    slug: "dev",
    description: "서버 인프라와 에이전트 연동",
    colorHex: "#0D9488",
    icon: "server",
  },
  {
    name: "디자인팀",
    slug: "design",
    description: "UI와 디자인 시스템",
    colorHex: "#E11D48",
    icon: "sparkles",
  },
  {
    name: "운영팀",
    slug: "ops",
    description: "서비스 운영과 고객 지원",
    colorHex: "#D97706",
    icon: "shield",
  },
];

const STORAGE_KEY = "coop.admin.teamExtras.v1";

export function isValidHexColor(value: string): boolean {
  return /^#[0-9A-Fa-f]{6}$/.test(value.trim());
}

export function normalizeHexColor(value: string): string {
  const trimmed = value.trim().toUpperCase();
  if (isValidHexColor(trimmed)) return trimmed;
  return "#2563EB";
}

export function resolveTeamColorStyle(hex: string): { solid: string; bg: string; fg: string } {
  const normalized = normalizeHexColor(hex);
  const matched = TEAM_COLOR_SWATCHES.find((s) => s.solid.toUpperCase() === normalized);
  if (matched) {
    return { solid: matched.solid, bg: matched.bg, fg: matched.fg };
  }
  return {
    solid: normalized,
    bg: `color-mix(in srgb, ${normalized} 11%, white)`,
    fg: `color-mix(in srgb, ${normalized} 82%, #14161B)`,
  };
}

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function defaultTeamExtras(slug: string): TeamExtras {
  const key = slug.trim().toLowerCase();
  if (key === "product") return { colorHex: "#7C5CE7", icon: "layers" };
  if (key === "design") return { colorHex: "#E11D48", icon: "sparkles" };
  if (key === "dev" || key === "engineering") return { colorHex: "#0D9488", icon: "server" };
  if (key === "ops" || key === "operations") return { colorHex: "#D97706", icon: "shield" };
  if (key === "research") return { colorHex: "#2563EB", icon: "globe" };

  const palette = TEAM_COLOR_SWATCHES.slice(1);
  const picked = palette[hashString(key || "team") % palette.length];
  return {
    colorHex: picked?.solid ?? "#2563EB",
    icon: "layers",
  };
}

function readStore(): Record<string, TeamExtras> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as Record<string, TeamExtras>;
  } catch {
    return {};
  }
}

function writeStore(next: Record<string, TeamExtras>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 저장소 한도 또는 보안 정책 차단 시 메모리 흐름 유지
  }
}

export function loadTeamExtras(teamId: string, slug: string): TeamExtras {
  const store = readStore();
  const saved = store[teamId];
  if (saved && isValidHexColor(saved.colorHex)) {
    const validIcon =
      saved.icon === null || TEAM_PICKER_ICONS.includes(saved.icon)
        ? saved.icon
        : defaultTeamExtras(slug).icon;
    return { colorHex: saved.colorHex.toUpperCase(), icon: validIcon };
  }
  return defaultTeamExtras(slug);
}

export function saveTeamExtras(teamId: string, extras: TeamExtras): void {
  const store = readStore();
  store[teamId] = {
    colorHex: normalizeHexColor(extras.colorHex),
    icon: extras.icon,
  };
  writeStore(store);
}

export function removeTeamExtras(teamId: string): void {
  const store = readStore();
  if (!(teamId in store)) return;
  delete store[teamId];
  writeStore(store);
}

export function normalizeTeamSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
}

export interface TeamTreeRow {
  team: TeamView;
  depth: number;
  hasChildren: boolean;
  childCount: number;
  isLastChild: boolean;
  /** 각 상위 depth의 수직 연장선 표시 여부 (true면 연장선 필요) */
  ancestorHasNext: boolean[];
  descendantIds: Set<string>;
}

/**
 * TeamView 목록을 parentId · position 기준으로 정렬하고 DFS 평탄화합니다.
 */
export function buildTeamTreeRows(teams: readonly TeamView[]): TeamTreeRow[] {
  const byId = new Map<string, TeamView>();
  for (const t of teams) byId.set(t.id, t);

  const childrenMap = new Map<string | null, TeamView[]>();
  for (const t of teams) {
    const parentKey = t.parentId && byId.has(t.parentId) ? t.parentId : null;
    const list = childrenMap.get(parentKey) ?? [];
    list.push(t);
    childrenMap.set(parentKey, list);
  }

  for (const list of childrenMap.values()) {
    list.sort((a, b) => {
      if (a.position !== b.position) return a.position - b.position;
      return a.name.localeCompare(b.name, "ko");
    });
  }

  const collectDescendants = (id: string, visited = new Set<string>()): Set<string> => {
    const result = new Set<string>();
    const children = childrenMap.get(id) ?? [];
    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      result.add(child.id);
      for (const d of collectDescendants(child.id, visited)) {
        result.add(d);
      }
    }
    return result;
  };

  const rows: TeamTreeRow[] = [];
  const visited = new Set<string>();

  const walk = (parentKey: string | null, depth: number, ancestorHasNext: boolean[]) => {
    const list = childrenMap.get(parentKey) ?? [];
    list.forEach((team, idx) => {
      if (visited.has(team.id)) return;
      visited.add(team.id);
      const children = childrenMap.get(team.id) ?? [];
      const isLastChild = idx === list.length - 1;
      rows.push({
        team,
        depth,
        hasChildren: children.length > 0,
        childCount: children.length,
        isLastChild,
        ancestorHasNext,
        descendantIds: collectDescendants(team.id),
      });
      if (children.length > 0) {
        walk(team.id, depth + 1, [...ancestorHasNext, !isLastChild]);
      }
    });
  };

  walk(null, 0, []);
  return rows;
}
