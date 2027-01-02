import type { OAuthScope } from "@/shared/api/types";
import type { IconName } from "@/shared/ui/icon";

export interface OAuthScopeMeta {
  readonly scope: OAuthScope;
  readonly label: string;
  readonly description: string;
  readonly icon: IconName;
}

export const OAUTH_SCOPE_LIST: readonly OAuthScopeMeta[] = [
  {
    scope: "identity:read",
    label: "내 프로필 · 역할 정보 읽기",
    description: "이름, 이메일, 타이틀, 보유 역할과 대표 소속 팀을 확인합니다.",
    icon: "user",
  },
  {
    scope: "org:read",
    label: "워크스페이스 멤버 · 팀 트리 읽기",
    description: "멤버 목록(이름·이메일·타이틀·상태)과 팀 트리·리더 정보를 조회합니다.",
    icon: "users",
  },
  {
    scope: "notifications:write",
    label: "Fellow 통합 알림 발송",
    description: "구성원이나 그룹에게 알림과 딥링크를 보냅니다.",
    icon: "bell",
  },
  {
    scope: "calendar:write",
    label: "Fellow 통합 캘린더 일정 동기화",
    description: "외부 플러그인의 일정을 통합 캘린더 읽기 전용 레이어에 반영합니다.",
    icon: "calendar",
  },
  {
    scope: "files:read",
    label: "이 앱의 첨부 파일 읽기",
    description: "이 앱에 업로드된 파일과 문서를 조회합니다.",
    icon: "folder",
  },
  {
    scope: "files:write",
    label: "이 앱의 첨부 파일 업로드 · 삭제",
    description: "이 앱 전용 격리 저장소에 파일을 올리거나 삭제합니다.",
    icon: "upload",
  },
  {
    scope: "ontology:read",
    label: "워크스페이스 지식베이스 읽기",
    description: "회사 제품, 정책, 용어 등 지식베이스 정보를 조회합니다.",
    icon: "layers",
  },
  {
    scope: "ontology:propose",
    label: "지식베이스 변경 초안 제안",
    description: "검토 대기(needs-review) 신규·수정 초안을 제안합니다.",
    icon: "edit",
  },
  {
    scope: "ontology:write",
    label: "지식베이스 항목 생성 · 즉시 반영",
    description: "관리 권한이 있는 경우 항목을 즉시 생성·수정·교체합니다.",
    icon: "edit",
  },
  {
    scope: "projects:write",
    label: "프로젝트 온보딩 · 등록",
    description: "새 저장소를 워크스페이스 프로젝트로 자동 등록합니다.",
    icon: "folder",
  },
  {
    scope: "catalog:read",
    label: "플러그인 카탈로그 · 스킬 읽기",
    description: "승인된 스킬, MCP 명세, 번들 목록을 탐색합니다.",
    icon: "grid",
  },
  {
    scope: "catalog:write",
    label: "플러그인 카탈로그 · 스킬 발행 및 제안",
    description: "로컬 원천 스킬·규칙의 새 버전을 발행하거나 개선안을 제안합니다.",
    icon: "upload",
  },
  {
    scope: "mcp:read",
    label: "Remote MCP 연결",
    description: "외부 로컬 에이전트가 Fellow Remote MCP 서버(/mcp)에 연결합니다.",
    icon: "bolt",
  },
];

export const OAUTH_SCOPE_MAP: Readonly<Record<OAuthScope, OAuthScopeMeta>> =
  Object.fromEntries(OAUTH_SCOPE_LIST.map((item) => [item.scope, item])) as Record<
    OAuthScope,
    OAuthScopeMeta
  >;

export interface OAuthScopeGroupItem {
  readonly scope: OAuthScope;
  readonly shortLabel: string;
  readonly isWrite?: boolean;
  readonly meta: OAuthScopeMeta;
}

export interface OAuthScopeGroup {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly items: readonly OAuthScopeGroupItem[];
}

interface OAuthScopeGroupDef {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly entries: ReadonlyArray<{
    readonly scope: OAuthScope;
    readonly shortLabel: string;
    readonly isWrite?: boolean;
  }>;
}

const OAUTH_SCOPE_GROUP_DEFS: readonly OAuthScopeGroupDef[] = [
  {
    id: "identity",
    label: "프로필 · 조직",
    icon: "user",
    entries: [
      { scope: "identity:read", shortLabel: "프로필" },
      { scope: "org:read", shortLabel: "멤버·팀" },
    ],
  },
  {
    id: "ontology",
    label: "지식베이스",
    icon: "layers",
    entries: [
      { scope: "ontology:read", shortLabel: "읽기" },
      { scope: "ontology:propose", shortLabel: "제안" },
      { scope: "ontology:write", shortLabel: "쓰기", isWrite: true },
    ],
  },
  {
    id: "catalog",
    label: "카탈로그 · 스킬",
    icon: "grid",
    entries: [
      { scope: "catalog:read", shortLabel: "읽기" },
      { scope: "catalog:write", shortLabel: "발행", isWrite: true },
    ],
  },
  {
    id: "projects",
    label: "프로젝트",
    icon: "folder",
    entries: [{ scope: "projects:write", shortLabel: "등록", isWrite: true }],
  },
  {
    id: "files",
    label: "첨부 파일",
    icon: "folder",
    entries: [
      { scope: "files:read", shortLabel: "읽기" },
      { scope: "files:write", shortLabel: "쓰기", isWrite: true },
    ],
  },
  {
    id: "workspace",
    label: "알림 · 캘린더",
    icon: "bell",
    entries: [
      { scope: "notifications:write", shortLabel: "알림", isWrite: true },
      { scope: "calendar:write", shortLabel: "캘린더", isWrite: true },
    ],
  },
  {
    id: "mcp",
    label: "Remote MCP",
    icon: "bolt",
    entries: [{ scope: "mcp:read", shortLabel: "연결" }],
  },
];

/**
 * 요청된 OAuth 스코프를 도메인별 그룹으로 묶어 동의 화면에서 한눈에 보여줍니다.
 */
export function groupOAuthScopes(scopes: ReadonlyArray<OAuthScope>): OAuthScopeGroup[] {
  const scopeSet = new Set<OAuthScope>(scopes);
  const groups: OAuthScopeGroup[] = [];

  for (const def of OAUTH_SCOPE_GROUP_DEFS) {
    const items = def.entries
      .filter((entry) => scopeSet.has(entry.scope))
      .map((entry) => ({
        scope: entry.scope,
        shortLabel: entry.shortLabel,
        isWrite: entry.isWrite,
        meta: OAUTH_SCOPE_MAP[entry.scope],
      }));
    if (items.length > 0) {
      groups.push({
        id: def.id,
        label: def.label,
        icon: def.icon,
        items,
      });
    }
  }

  return groups;
}
