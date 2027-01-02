import {
  LOCAL_PROVIDERS_UI_ENABLED,
  isDesktopRuntime,
  isLocalProvidersUiEnabled,
} from "@/shared/platform/runtime";
import type { PermissionKey } from "@/shared/api/types";
import type { IconName } from "@/shared/ui/icon";

export type NavSpace = "workspace" | "account" | "admin";

export type DenNavPath =
  | "/"
  | "/messages"
  | "/inbox"
  | "/calendar"
  | "/org"
  | "/plugins"
  | "/builder"
  | "/knowledge"
  | "/account"
  | "/account/profile"
  | "/account/notifications"
  | "/account/chat"
  | "/account/bot"
  | "/account/display"
  | "/account/developer"
  | "/account/local-providers"
  | "/account/mcp"
  | "/account/updates"
  | "/admin"
  | "/admin/agents"
  | "/admin/members"
  | "/admin/users"
  | "/admin/bots"
  | "/admin/llm"
  | "/admin/branding"
  | "/admin/messaging"
  | "/admin/mail"
  | "/admin/storage"
  | "/admin/teams"
  | "/admin/roles"
  | "/admin/audit-logs";

export interface NavItem {
  id?: string;
  to: DenNavPath;
  search?: Readonly<Record<string, string>>;
  matchPaths?: readonly string[];
  label: string;
  shortLabel?: string;
  description?: string;
  icon: IconName;
  exact?: boolean;
  adminOnly?: boolean;
  desktopOnly?: boolean;
  localProvidersOnly?: boolean;
  requiredPermission?: PermissionKey;
  disabled?: boolean;
  soonLabel?: string;
}

/**
 * UI v2 워크스페이스 핵심 탐색 항목 (사이드바 상단 고정 · 모바일 PhoneBar · 검색용).
 */
export const WORKSPACE_NAV_ITEMS: readonly NavItem[] = [
  {
    id: "ws-inbox",
    to: "/inbox",
    matchPaths: ["/inbox"],
    label: "알림",
    shortLabel: "알림",
    description: "받은함 · 승인 요청 · 멘션 · 외부 제품 알림 · 저장됨",
    icon: "bell",
  },
  {
    id: "ws-home",
    to: "/",
    exact: true,
    matchPaths: ["/messages"],
    label: "홈",
    shortLabel: "홈",
    description: "캘린더 · 멤버 · 채널 · 다이렉트 메시지",
    icon: "home",
  },
  {
    id: "ws-calendar",
    to: "/calendar",
    matchPaths: ["/calendar"],
    label: "캘린더",
    shortLabel: "캘린더",
    description: "워크스페이스 · 팀 · 개인 · 외부 앱 통합 일정",
    icon: "calendar",
  },
  {
    id: "ws-org",
    to: "/org",
    matchPaths: ["/org"],
    label: "멤버",
    shortLabel: "멤버",
    description: "멤버 · 에이전트 · 팀 디렉토리",
    icon: "sticker-smile-square",
  },
  {
    id: "ws-apps",
    to: "/plugins",
    matchPaths: ["/plugins", "/apps"],
    label: "플러그인",
    shortLabel: "플러그인",
    description: "워크스페이스 플러그인 목록 · 실행",
    icon: "widget-4",
  },
  {
    id: "ws-builder",
    to: "/builder",
    matchPaths: ["/builder"],
    label: "빌더",
    shortLabel: "빌더",
    description: "에이전틱 빌더 · 플러그인 제작",
    icon: "layers",
  },
  {
    id: "ws-knowledge",
    to: "/knowledge",
    matchPaths: ["/knowledge", "/ontology"],
    label: "지식베이스",
    shortLabel: "지식베이스",
    description: "항목 · 변경 제안 · 점검 · 유형 · 규칙",
    icon: "database",
  },
];

/** 검색용 지식베이스 탐색 항목 */
export const ONTOLOGY_SEARCH_NAV_ITEM: NavItem = {
  to: "/knowledge",
  matchPaths: ["/knowledge", "/ontology"],
  label: "지식베이스",
  shortLabel: "지식베이스",
  description: "회사 지식 관계 · 영향도 · 변경 제안",
  icon: "database",
};

export const NOTIFICATIONS_NAV_ITEM: NavItem = {
  to: "/inbox",
  label: "알림",
  shortLabel: "알림",
  description: "받은함 · 외부 제품 알림 · 멘션 · 승인 요청",
  icon: "bell",
};

export const ACCOUNT_NAV_ITEMS: readonly NavItem[] = [
  {
    id: "acc-profile",
    to: "/account",
    exact: true,
    matchPaths: ["/account/profile"],
    label: "내 프로필 · 상태",
    shortLabel: "프로필",
    description: "표시 이름 · 직함 · 상태 프리셋 · 소속 팀",
    icon: "user-id",
  },
  {
    id: "acc-notifications",
    to: "/account/notifications",
    label: "알림 · 방해 금지",
    shortLabel: "알림",
    description: "전역 알림 수준 · 방해 금지 시간대 · 키워드",
    icon: "bell",
  },
  {
    id: "acc-chat",
    to: "/account/chat",
    label: "채팅 · 에이전트",
    shortLabel: "채팅",
    description: "전송 키 · 대화 밀도 · 에이전트 표시 · 허용 도구",
    icon: "chat-round",
  },
  {
    id: "acc-display",
    to: "/account/display",
    label: "화면",
    shortLabel: "화면",
    description: "밝기 모드 · 화면 배치 · 크기 · 크루 캐릭터",
    icon: "palette",
  },
  {
    id: "acc-developer",
    to: "/account/developer",
    label: "보안 · 연결 · 토큰",
    shortLabel: "보안 · 토큰",
    description: "비밀번호 · 로그인 기기 · SSO 연결 · MCP 토큰",
    icon: "shield-lock",
  },
  {
    id: "acc-local-providers",
    to: "/account/local-providers",
    label: "로컬 프로바이더",
    shortLabel: "프로바이더",
    description: "Claude · Codex · Antigravity CLI 연결 및 다중 계정 관리",
    icon: "cpu-bolt",
    desktopOnly: true,
    localProvidersOnly: true,
  },
  {
    id: "acc-local-mcp",
    to: "/account/mcp",
    label: "도구 / MCP",
    shortLabel: "MCP",
    description: "로컬 에이전트 MCP 자동 탐색 및 가져오기",
    icon: "plug",
    desktopOnly: true,
    localProvidersOnly: true,
  },
  {
    id: "acc-updates",
    to: "/account/updates",
    label: "업데이트",
    shortLabel: "업데이트",
    description: LOCAL_PROVIDERS_UI_ENABLED
      ? "데스크톱 앱 및 로컬 프로바이더 CLI 자동 업데이트"
      : "Fellow 데스크톱 앱 자동 업데이트 및 릴리스 채널",
    icon: "download",
    desktopOnly: true,
  },
];

export interface NavGroup {
  label: string;
  items: readonly NavItem[];
}

/**
 * Fellow 관리자 공간 2그룹 7메뉴 (ADR-0010 · ADR-0011 · Stitch V2 DESIGN.md 기준).
 * AI 키 · 모델 설정은 '에이전트' 페이지 내부 2탭(에이전트 | 설정)으로 통합합니다.
 */
export const ADMIN_NAV_GROUPS: readonly NavGroup[] = [
  {
    label: "워크스페이스",
    items: [
      {
        id: "admin-branding",
        to: "/admin/branding",
        label: "브랜딩",
        shortLabel: "브랜딩",
        description: "워크스페이스 이름 · 로고 · 아이콘",
        icon: "server",
        adminOnly: true,
        requiredPermission: "settings.read",
      },
      {
        id: "admin-members",
        to: "/admin/members",
        matchPaths: ["/admin/members"],
        label: "멤버",
        shortLabel: "멤버",
        description: "멤버 목록 · 상세 정보 · 초대 · 상태 관리",
        icon: "sticker-smile-square",
        adminOnly: true,
        requiredPermission: "directory.read",
      },
      {
        id: "admin-agents",
        to: "/admin/agents",
        matchPaths: ["/admin/agents", "/admin/bots", "/admin/llm"],
        label: "에이전트",
        shortLabel: "에이전트",
        description: "에이전트 스튜디오 · AI 키 및 모델 설정",
        icon: "bot",
        adminOnly: true,
        requiredPermission: "agents.manage",
      },
      {
        id: "admin-teams",
        to: "/admin/teams",
        matchPaths: ["/admin/teams"],
        label: "팀",
        shortLabel: "팀",
        description: "팀 계층 · 수동 순서 · 구성원 관리",
        icon: "cat",
        adminOnly: true,
        requiredPermission: "directory.read",
      },
      {
        id: "admin-roles",
        to: "/admin/roles",
        matchPaths: ["/admin/roles"],
        label: "역할",
        shortLabel: "역할",
        description: "역할 · 7개 영역 권한 수준 · 멤버 배정",
        icon: "shield-lock",
        adminOnly: true,
        requiredPermission: "roles.read",
      },
      {
        id: "admin-messaging",
        to: "/admin/messaging",
        matchPaths: ["/admin/messaging"],
        label: "메시징",
        shortLabel: "메시징",
        description: "기본 채널 · 첨부 제한 · 에이전트 승인 · 예산 정책",
        icon: "chat-round",
        adminOnly: true,
        requiredPermission: "settings.read",
      },
    ],
  },
  {
    label: "시스템",
    items: [
      {
        id: "admin-mail",
        to: "/admin/mail",
        matchPaths: ["/admin/mail", "/admin/smtp"],
        label: "메일",
        shortLabel: "메일",
        description: "SMTP 발송 설정 · 이메일 2단계 인증",
        icon: "letter",
        adminOnly: true,
        requiredPermission: "settings.read",
      },
      {
        id: "admin-storage",
        to: "/admin/storage",
        matchPaths: ["/admin/storage"],
        label: "스토리지",
        shortLabel: "스토리지",
        description: "로컬 CAS · S3 · R2 · MinIO 저장소 설정",
        icon: "database",
        adminOnly: true,
        requiredPermission: "settings.read",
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

function matchesSearchTab(
  itemSearch: Readonly<Record<string, string>> | undefined,
  currentSearchStr: string,
): boolean {
  const params = new URLSearchParams(currentSearchStr);
  const currentTab = params.get("tab") ?? "";
  const targetTab = itemSearch?.tab ?? "";
  if (targetTab) {
    return currentTab === targetTab;
  }
  if (!currentTab) return true;
  if (currentTab === "users") return true;
  return false;
}

export function isNavItemActive(
  pathname: string,
  item: Pick<NavItem, "to" | "exact" | "search" | "matchPaths" | "disabled">,
  searchStr = "",
): boolean {
  if (item.disabled) return false;
  if (item.matchPaths?.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return true;
  }
  if (item.exact) {
    return pathname === item.to;
  }
  const pathMatched = pathname === item.to || pathname.startsWith(`${item.to}/`);
  if (!pathMatched) return false;
  if (item.to === "/admin/users") {
    return matchesSearchTab(item.search, searchStr);
  }
  return true;
}

export function getSpaceTitle(space: NavSpace): string {
  switch (space) {
    case "admin":
      return "운영 · 관리";
    case "account":
      return "내 계정";
    case "workspace":
      return "Fellow";
  }
}

export function getSearchableNavItems(isAdmin: boolean): readonly NavItem[] {
  const desktop = isDesktopRuntime();
  const localProviders = isLocalProvidersUiEnabled();
  return [
    ...WORKSPACE_NAV_ITEMS,
    ...ACCOUNT_NAV_ITEMS.filter(
      (item) => (!item.desktopOnly || desktop) && (!item.localProvidersOnly || localProviders),
    ),
    ...(isAdmin ? ADMIN_NAV_ITEMS.filter((item) => !item.disabled) : []),
  ];
}

export function findNavItemByPathname(
  pathname: string,
  isAdmin: boolean,
  searchStr = "",
): NavItem | undefined {
  const all = getSearchableNavItems(isAdmin);
  return all.find((item) => isNavItemActive(pathname, item, searchStr));
}
