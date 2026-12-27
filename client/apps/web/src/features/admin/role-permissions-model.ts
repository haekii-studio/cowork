import type {
  PermissionDomainId,
  PermissionDomainMeta,
  PermissionKey,
} from "@/shared/api/types";
import type { IconName } from "@/shared/ui/icon";

export const FALLBACK_PERMISSION_DOMAINS: readonly PermissionDomainMeta[] = [
  {
    id: "settings",
    label: "워크스페이스 설정",
    description: "브랜딩, 메일, 스토리지, Git 연동",
    icon: "settings",
    levels: [
      { id: "none", label: "없음", keys: [], tier: 0 },
      { id: "read", label: "조회", keys: ["settings.read"], tier: 1 },
      { id: "manage", label: "관리", keys: ["settings.read", "settings.manage"], tier: 3 },
    ],
  },
  {
    id: "directory",
    label: "멤버 · 팀",
    description: "멤버 초대·프로필, 팀·조직도",
    icon: "users",
    levels: [
      { id: "none", label: "없음", keys: [], tier: 0 },
      { id: "read", label: "조회", keys: ["directory.read"], tier: 1 },
      { id: "manage", label: "관리", keys: ["directory.read", "directory.manage"], tier: 3 },
    ],
  },
  {
    id: "roles",
    label: "역할 · 권한",
    description: "역할 생성·편집·삭제·배정",
    icon: "shield-lock",
    levels: [
      { id: "none", label: "없음", keys: [], tier: 0 },
      { id: "read", label: "조회", keys: ["roles.read"], tier: 1 },
      { id: "manage", label: "관리", keys: ["roles.read", "roles.manage"], tier: 3 },
    ],
  },
  {
    id: "audit",
    label: "감사 로그",
    description: "보안, 로그인, 외부 MCP 호출 기록",
    icon: "layers",
    levels: [
      { id: "none", label: "없음", keys: [], tier: 0 },
      { id: "read", label: "조회", keys: ["audit.read"], tier: 1 },
    ],
  },
  {
    id: "agents",
    label: "에이전트 · 협업",
    description: "메시지, 개인/공용 에이전트, AI 키",
    icon: "bot",
    levels: [
      { id: "none", label: "없음", keys: [], tier: 0 },
      { id: "use", label: "사용", keys: ["agents.use"], tier: 2 },
      { id: "manage", label: "관리", keys: ["agents.use", "agents.manage"], tier: 3 },
    ],
  },
  {
    id: "apps",
    label: "앱 · MCP",
    description: "개인 앱·PAT, 팀 게시, OAuth SSO 승인",
    icon: "plug",
    levels: [
      { id: "none", label: "없음", keys: [], tier: 0 },
      { id: "use", label: "사용", keys: ["apps.use"], tier: 2 },
      { id: "publish", label: "팀 게시", keys: ["apps.use", "apps.publish"], tier: 2 },
      {
        id: "approve",
        label: "승인·관리",
        keys: ["apps.use", "apps.publish", "apps.approve"],
        tier: 3,
      },
    ],
  },
  {
    id: "knowledge",
    label: "온톨로지 · 스킬",
    description: "조직 지식, 스킬, 개발 가이드",
    icon: "database",
    levels: [
      { id: "none", label: "없음", keys: [], tier: 0 },
      { id: "read", label: "조회", keys: ["knowledge.read"], tier: 1 },
      { id: "propose", label: "제안", keys: ["knowledge.read", "knowledge.propose"], tier: 2 },
      {
        id: "write",
        label: "편집·승인",
        keys: ["knowledge.read", "knowledge.propose", "knowledge.write"],
        tier: 3,
      },
    ],
  },
];

export type RoleDomainLevelMap = Record<PermissionDomainId, string>;

export function resolveDomains(
  domains: readonly PermissionDomainMeta[] | undefined,
): readonly PermissionDomainMeta[] {
  return domains && domains.length > 0 ? domains : FALLBACK_PERMISSION_DOMAINS;
}

export function deriveDomainLevels(
  permissions: readonly PermissionKey[],
  domains: readonly PermissionDomainMeta[],
): RoleDomainLevelMap {
  const held = new Set<PermissionKey>(permissions);
  const map = {} as RoleDomainLevelMap;

  for (const domain of domains) {
    let matchedId = domain.levels[0]?.id ?? "none";
    for (const level of domain.levels) {
      if (level.keys.length > 0 && level.keys.every((k) => held.has(k))) {
        matchedId = level.id;
      }
    }
    map[domain.id] = matchedId;
  }

  return map;
}

export function buildPermissionsFromDomainLevels(
  levels: RoleDomainLevelMap,
  domains: readonly PermissionDomainMeta[],
): PermissionKey[] {
  const set = new Set<PermissionKey>();
  for (const domain of domains) {
    const selectedId = levels[domain.id];
    const found = domain.levels.find((l) => l.id === selectedId);
    if (!found) continue;
    for (const key of found.keys) {
      set.add(key);
    }
  }
  return Array.from(set);
}

export function summarizeRoleLevels(
  permissions: readonly PermissionKey[],
  domains: readonly PermissionDomainMeta[],
  isOwner = false,
): string {
  if (isOwner) return "전체 관리";
  const levels = deriveDomainLevels(permissions, domains);
  let manage = 0;
  let mid = 0;
  let read = 0;
  for (const domain of domains) {
    const lv = domain.levels.find((l) => l.id === levels[domain.id]);
    if (!lv || lv.tier === 0) continue;
    if (lv.tier === 3) manage += 1;
    else if (lv.tier === 2) mid += 1;
    else if (lv.tier === 1) read += 1;
  }
  if (manage === domains.filter((d) => d.levels.some((l) => l.tier === 3)).length && read >= 1) {
    const allMax = domains.every((d) => {
      const maxLv = d.levels[d.levels.length - 1];
      return levels[d.id] === maxLv?.id;
    });
    if (allMax) return "전체 관리";
  }
  const parts: string[] = [];
  if (manage > 0) parts.push(`관리 ${manage}`);
  if (mid > 0) parts.push(`사용·제안 ${mid}`);
  if (read > 0) parts.push(`조회 ${read}`);
  return parts.length > 0 ? parts.join(" · ") : "권한 없음";
}

export function normalizeRoleSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
}

const KNOWN_ICONS = new Set<string>([
  "settings",
  "users",
  "shield-lock",
  "layers",
  "bot",
  "plug",
  "database",
]);

export function resolveDomainIcon(icon: string): IconName {
  return (KNOWN_ICONS.has(icon) ? icon : "layers") as IconName;
}

export type RoleSeedPresetId = "empty" | "member" | "admin";

export interface RoleSeedPreset {
  id: RoleSeedPresetId;
  title: string;
  description: string;
  summary: string;
}

export const ROLE_SEED_PRESETS: readonly RoleSeedPreset[] = [
  {
    id: "empty",
    title: "빈 권한으로 시작",
    description: "모든 영역을 없음으로 두고 직접 골라요.",
    summary: "0개 영역",
  },
  {
    id: "member",
    title: "멤버 권한 복제",
    description: "에이전트·앱 사용, 지식 제안을 포함해요.",
    summary: "3개 영역",
  },
  {
    id: "admin",
    title: "관리자 권한 복제",
    description: "전체 관리에서 불필요한 영역만 줄여요.",
    summary: "7개 영역",
  },
];

export const DEFAULT_MEMBER_SEED_KEYS: readonly PermissionKey[] = [
  "agents.use",
  "apps.use",
  "knowledge.read",
  "knowledge.propose",
];
