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
 * Co-op 워크스페이스 주 네비게이션 4축 (ADR-0009):
 * 메시지 · 앱(+ 개인 DB 즐겨찾기 하위 트리) · 익스텐션 · 알림함
 */
export const WORKSPACE_NAV_ITEMS: readonly NavItem[] = [
  {
    to: "/messages",
    label: "메시지",
    shortLabel: "메시지",
    description: "팀원 DM · 그룹 채팅 · 개인/조직 AI 봇 · 자율 스케줄",
    icon: "chat",
  },
  {
    to: "/explore",
    label: "앱",
    shortLabel: "앱",
    description: "설치된 사내 인앱 · 즐겨찾기 · 멀티탭 워크스페이스",
    icon: "grid",
  },
  {
    to: "/catalog",
    label: "익스텐션",
    shortLabel: "익스텐션",
    description: "업무 앱 · Haekii 공식 및 우리 조직 스킬",
    icon: "shapes",
  },
  {
    to: "/notifications",
    label: "알림함",
    shortLabel: "알림",
    description: "인앱 알림 · 채팅 멘션 · 딥링크 바로가기",
    icon: "bell",
  },
];

/** 주 사이드바에서 분리되어 통합 검색(Ctrl+K)과 직접 경로로 접근하는 Git 기반 읽기 전용 온톨로지 */
export const ONTOLOGY_SEARCH_NAV_ITEM: NavItem = {
  to: "/ontology",
  label: "온톨로지 (읽기 전용)",
  shortLabel: "온톨로지",
  description: "Git 동기화 회사 제품 · 정책 · 인프라 관계 및 영향도 분석",
  icon: "layers",
};

export const NOTIFICATIONS_NAV_ITEM: NavItem = WORKSPACE_NAV_ITEMS[3]!;

export const ACCOUNT_NAV_ITEMS: readonly NavItem[] = [
  {
    to: "/account",
    label: "내 정보",
    shortLabel: "내 정보",
    description: "프로필 · 권한 · 로그인 기기",
    icon: "user",
    exact: true,
  },
  {
    to: "/account/bot",
    label: "내 봇 설정",
    shortLabel: "내 봇",
    description: "캐릭터 외형 · 지침 · 도구 · 기억 · 사용 통계",
    icon: "wand",
  },
  {
    to: "/account/display",
    label: "화면 설정",
    shortLabel: "화면",
    description: "다크 모드 · 화면 배치 · 크기",
    icon: "palette",
  },
  {
    to: "/account/developer",
    label: "개발자 연동",
    shortLabel: "개발자",
    description: "액세스 토큰 · 로컬 에이전트 MCP 연결",
    icon: "code",
  },
];

export interface NavGroup {
  label: string;
  items: readonly NavItem[];
}

/**
 * Co-op 관리자 공간 사이드바 메뉴:
 * 봇 · AI(사내 봇 · AI 키 · 모델) / 조직 · 보안(멤버·역할·팀 · 워크스페이스 · 감사 로그) / 연동(Git 연동)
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
  {
    label: "조직 · 보안",
    items: [
      {
        to: "/admin/users",
        label: "멤버 · 역할 · 팀",
        shortLabel: "멤버",
        description: "멤버 프로필·AI 한도, 역할 권한 스위치 16종, 선택적 팀 트리 관리",
        icon: "users",
        adminOnly: true,
      },
      {
        to: "/admin/branding",
        label: "워크스페이스",
        shortLabel: "워크스페이스",
        description: "회사 이름 · 로고 · 아이콘 · SMTP 메일 · 로그인 2FA",
        icon: "palette",
        adminOnly: true,
      },
      {
        to: "/admin/audit-logs",
        label: "감사 로그",
        shortLabel: "감사로그",
        description: "보안 · 인앱 OAuth 이벤트 및 외부 MCP 호출 기록",
        icon: "history",
        adminOnly: true,
      },
    ],
  },
  {
    label: "연동",
    items: [
      {
        to: "/admin/git",
        label: "Git 연동",
        shortLabel: "Git 연동",
        description: "다중 Git 호스팅(GitHub·GitLab·Gitea) · 저장소 자동 발견 · 공개 스킬 피드",
        icon: "git-branch",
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
  return [
    ...WORKSPACE_NAV_ITEMS,
    ONTOLOGY_SEARCH_NAV_ITEM,
    ...ACCOUNT_NAV_ITEMS,
    ...(isAdmin ? ADMIN_NAV_ITEMS : []),
  ];
}

export function findNavItemByPathname(pathname: string, isAdmin: boolean): NavItem | undefined {
  const all = getSearchableNavItems(isAdmin);
  return all.find((item) => isNavItemActive(pathname, item));
}
