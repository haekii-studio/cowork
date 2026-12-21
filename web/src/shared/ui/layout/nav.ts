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
  | "/admin/governance"
  | "/admin/branding"
  | "/admin/bots"
  | "/admin/llm"
  | "/admin/feeds"
  | "/admin/projects"
  | "/admin/users"
  | "/admin/groups"
  | "/admin/smtp"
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
    to: "/messages",
    label: "메시지",
    shortLabel: "메시지",
    description: "팀원 DM · 그룹 채팅 · 개인/조직 AI 봇 · 자율 스케줄",
    icon: "chat",
  },
  {
    to: "/explore",
    label: "탐색",
    shortLabel: "탐색",
    description: "설치된 업무 인앱 런처 · 멀티탭 워크스페이스",
    icon: "compass",
  },
  {
    to: "/ontology",
    label: "지식 허브",
    shortLabel: "지식",
    description: "회사 제품 · 정책 · 인프라 · 용어",
    icon: "layers",
  },
  {
    to: "/catalog",
    label: "마켓스토어",
    shortLabel: "마켓",
    description: "업무 인앱 · 에이전트 스킬 · 승인 MCP · 번들",
    icon: "shapes",
  },
];

/** 사이드바 하단 유틸리티와 모바일 더보기·빠른 검색에서 공용으로 참조하는 알림함 항목 */
export const NOTIFICATIONS_NAV_ITEM: NavItem = {
  to: "/notifications",
  label: "알림함",
  shortLabel: "알림",
  description: "인앱 알림 목록 · 상세 확인 · 바로가기",
  icon: "bell",
};

export const ACCOUNT_NAV_ITEMS: readonly NavItem[] = [
  {
    to: "/account",
    label: "내 정보",
    shortLabel: "내 정보",
    description: "프로필 · 권한 · 로그인 정보",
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
    description: "액세스 토큰 · 프로젝트 MCP 설정 코드",
    icon: "code",
  },
];

export interface NavGroup {
  label: string;
  items: readonly NavItem[];
}

export const ADMIN_NAV_GROUPS: readonly NavGroup[] = [
  {
    label: "워크스페이스 · 지식",
    items: [
      {
        to: "/admin/branding",
        label: "워크스페이스 브랜딩",
        shortLabel: "브랜딩",
        description: "회사 이름 · 로고 · 파비콘 · 앱 아이콘",
        icon: "palette",
        adminOnly: true,
      },
      {
        to: "/admin/governance",
        label: "검토 · 일괄 가져오기",
        shortLabel: "검토",
        description: "등록 요청 승인 · YAML 일괄 등록",
        icon: "check-circle",
        adminOnly: true,
      },
    ],
  },
  {
    label: "AI · 외부 연동",
    items: [
      {
        to: "/admin/bots",
        label: "조직 봇 관리",
        shortLabel: "조직 봇",
        description: "전사 공용 봇 제작 · 외형 · 루틴 · 비용 통계",
        icon: "sparkles",
        adminOnly: true,
      },
      {
        to: "/admin/llm",
        label: "AI 모델 설정",
        shortLabel: "AI 모델",
        description: "OpenAI · Anthropic · Gemini 등 API 키 관리",
        icon: "wand",
        adminOnly: true,
      },
      {
        to: "/admin/feeds",
        label: "외부 스킬 동기화",
        shortLabel: "동기화",
        description: "공개 Git 저장소에서 스킬 자동 가져오기",
        icon: "refresh",
        adminOnly: true,
      },
      {
        to: "/admin/projects",
        label: "허용된 프로젝트",
        shortLabel: "프로젝트",
        description: "MCP 연결 허용 프로젝트 · 연결 파일 관리",
        icon: "folder",
        adminOnly: true,
      },
    ],
  },
  {
    label: "팀 · 보안",
    items: [
      {
        to: "/admin/users",
        label: "사용자 · 초대",
        shortLabel: "사용자",
        description: "팀원 초대장 · 계정 생성 · 활성 상태 관리",
        icon: "users",
        adminOnly: true,
      },
      {
        to: "/admin/groups",
        label: "그룹",
        shortLabel: "그룹",
        description: "인앱 접근 · 통합 알림 수신 대상 그룹 관리",
        icon: "layers",
        adminOnly: true,
      },
      {
        to: "/admin/smtp",
        label: "SMTP 메일",
        shortLabel: "SMTP",
        description: "초대 메일 · 로그인 2단계 인증(2FA) 서버 설정",
        icon: "inbox",
        adminOnly: true,
      },
      {
        to: "/admin/audit-logs",
        label: "감사 · MCP 로그",
        shortLabel: "감사로그",
        description: "인앱·보안 감사 이력 및 외부 MCP 호출 기록",
        icon: "history",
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
    NOTIFICATIONS_NAV_ITEM,
    ...ACCOUNT_NAV_ITEMS,
    ...(isAdmin ? ADMIN_NAV_ITEMS : []),
  ];
}

export function findNavItemByPathname(pathname: string, isAdmin: boolean): NavItem | undefined {
  const all = getSearchableNavItems(isAdmin);
  return all.find((item) => isNavItemActive(pathname, item));
}
