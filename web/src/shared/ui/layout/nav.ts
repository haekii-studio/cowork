import type { IconName } from "@haekii-studio/ui-react/icons";

export type NavSpace = "workspace" | "account" | "admin";

export type DenNavPath =
  | "/"
  | "/assistant"
  | "/ontology"
  | "/catalog"
  | "/account"
  | "/account/display"
  | "/account/developer"
  | "/admin/governance"
  | "/admin/llm"
  | "/admin/feeds"
  | "/admin/projects"
  | "/admin/users"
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

export const WORKSPACE_NAV_ITEMS: readonly NavItem[] = [
  {
    to: "/",
    label: "피드",
    description: "에이전트 보고 · 팀 소식 · 온톨로지 알림",
    icon: "inbox",
    exact: true,
  },
  {
    to: "/assistant",
    label: "AI 비서",
    shortLabel: "비서",
    description: "1:1 개인 비서 · 온톨로지 · 장착 스킬 · 개인 기억",
    icon: "sparkles",
  },
  {
    to: "/ontology",
    label: "지식 허브",
    shortLabel: "지식",
    description: "레이어 1 온톨로지 · 정책 · 인프라",
    icon: "layers",
  },
  {
    to: "/catalog",
    label: "마켓스토어",
    shortLabel: "마켓",
    description: "레이어 2 에이전트 스킬 · 승인 MCP · 번들",
    icon: "shapes",
  },
];

export const ACCOUNT_NAV_ITEMS: readonly NavItem[] = [
  {
    to: "/account",
    label: "내 정보",
    description: "프로필 · 역할 · 계정 세션",
    icon: "user",
    exact: true,
  },
  {
    to: "/account/display",
    label: "화면 설정",
    description: "Haekii UI 테마 · 색 모드 · 셸 레이아웃 · 배율",
    icon: "palette",
  },
  {
    to: "/account/developer",
    label: "개발자 연동",
    description: "개인 PAT 토큰 · 프로젝트 Remote MCP 스니펫",
    icon: "code",
  },
];

export const ADMIN_NAV_ITEMS: readonly NavItem[] = [
  {
    to: "/admin/governance",
    label: "승인 · 시드 관리",
    description: "needs-review 승인 큐 · 레이어 1 YAML 임포트",
    icon: "check-circle",
    adminOnly: true,
  },
  {
    to: "/admin/llm",
    label: "LLM 프로바이더",
    description: "OpenAI · Anthropic · Google · 호환 모델 키 설정",
    icon: "wand",
    adminOnly: true,
  },
  {
    to: "/admin/feeds",
    label: "피드 소스 동기화",
    description: "공개 Git 저장소 단방향 스킬 수집",
    icon: "refresh",
    adminOnly: true,
  },
  {
    to: "/admin/projects",
    label: "프로젝트 화이트리스트",
    description: "Remote MCP 허용 프로젝트 · 마커 토큰",
    icon: "folder",
    adminOnly: true,
  },
  {
    to: "/admin/users",
    label: "사용자 관리",
    description: "팀원 계정 생성 · 역할 관리",
    icon: "users",
    adminOnly: true,
  },
  {
    to: "/admin/audit-logs",
    label: "MCP 감사 로그",
    description: "외부 에이전트 /mcp 호출 · 격리 가드 이력",
    icon: "history",
    adminOnly: true,
  },
];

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
      return "Den";
  }
}

export function getSearchableNavItems(isAdmin: boolean): readonly NavItem[] {
  return [
    ...WORKSPACE_NAV_ITEMS,
    ...ACCOUNT_NAV_ITEMS,
    ...(isAdmin ? ADMIN_NAV_ITEMS : []),
  ];
}
