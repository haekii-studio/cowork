import type { IconName } from "@/shared/ui/icon";

export type NavSpace = "workspace" | "account" | "admin";

export type DenNavPath =
  | "/"
  | "/messages"
  | "/explore"
  | "/notifications"
  | "/ontology"
  | "/catalog"
  | "/account"
  | "/account/bot"
  | "/account/display"
  | "/account/developer"
  | "/admin/git"
  | "/admin/users"
  | "/admin/bots"
  | "/admin/llm"
  | "/admin/branding"
  | "/admin/audit-logs";

export interface NavItem {
  to: DenNavPath;
  label: string;
  shortLabel?: string;
  description?: string;
  icon: IconName;
  exact?: boolean;
  adminOnly?: boolean;
}

/**
 * UI v2 재구축 진행 중: 확정된 화면만 단계적으로 연결합니다.
 * (메시지 · 알림 · 멤버 · 앱은 Stitch 시안 확정 후 순서대로 복원)
 */
export const WORKSPACE_NAV_ITEMS: readonly NavItem[] = [];

/** 주 사이드바에서 분리된 온톨로지 항목(v2 재구축 전 비노출) */
export const ONTOLOGY_SEARCH_NAV_ITEM: NavItem = {
  to: "/ontology",
  label: "온톨로지 (읽기 전용)",
  shortLabel: "온톨로지",
  description: "회사 지식 관계 및 영향도",
  icon: "layers",
};

export const NOTIFICATIONS_NAV_ITEM: NavItem = {
  to: "/notifications",
  label: "알림함",
  shortLabel: "알림",
  description: "인앱 알림 · 채팅 멘션",
  icon: "bell",
};

export const ACCOUNT_NAV_ITEMS: readonly NavItem[] = [];

export interface NavGroup {
  label: string;
  items: readonly NavItem[];
}

/**
 * Co-op 관리자 공간 사이드바 메뉴 (UI v2 1차: 확정된 '봇 · AI' 2화면만 노출).
 * 멤버·역할·팀, 워크스페이스, 사내 앱 관리는 시안 확정 후 순서대로 추가합니다.
 */
export const ADMIN_NAV_GROUPS: readonly NavGroup[] = [
  {
    label: "봇 · AI",
    items: [
      {
        to: "/admin/bots",
        label: "사내 봇",
        shortLabel: "사내 봇",
        description: "사내 공용 봇 캐릭터 · 소개 · 지침 · 도구 스튜디오",
        icon: "smile",
        adminOnly: true,
      },
      {
        to: "/admin/llm",
        label: "AI 키 · 모델",
        shortLabel: "AI 키",
        description: "회사 공용 AI API 키 · 기본 모델 · 토큰 정책",
        icon: "sparkles",
        adminOnly: true,
      },
    ],
  },
];

export const ADMIN_NAV_ITEMS: readonly NavItem[] = ADMIN_NAV_GROUPS.flatMap((group) => group.items);

export function spaceOf(pathname: string): NavSpace {
  if (pathname.startsWith("/admin")) return "admin";
  if (pathname.startsWith("/account")) return "account";
  return "workspace";
}

export function isNavItemActive(pathname: string, item: Pick<NavItem, "to" | "exact">): boolean {
  if (item.exact) {
    return pathname === item.to;
  }
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

export function getSpaceTitle(space: NavSpace): string {
  switch (space) {
    case "admin":
      return "운영 · 관리";
    case "account":
      return "내 계정";
    case "workspace":
      return "Co-op";
  }
}

export function getSearchableNavItems(isAdmin: boolean): readonly NavItem[] {
  return [...(isAdmin ? ADMIN_NAV_ITEMS : [])];
}

export function findNavItemByPathname(pathname: string, isAdmin: boolean): NavItem | undefined {
  const all = getSearchableNavItems(isAdmin);
  return all.find((item) => isNavItemActive(pathname, item));
}
