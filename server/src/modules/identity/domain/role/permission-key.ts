export type PermissionKey =
  | "org.settings"
  | "org.members"
  | "org.audit"
  | "apps.personal"
  | "apps.team.publish"
  | "apps.approve"
  | "mcp.token"
  | "skills.read"
  | "skills.propose"
  | "git.manage"
  | "ontology.read"
  | "ontology.propose"
  | "ontology.write"
  | "chat.use"
  | "bots.personal"
  | "bots.org.manage";

export type BillingSource = "org" | "personal";

export type PermissionGroupId = "org" | "collab" | "apps" | "ontology";

export interface PermissionDefinition {
  readonly key: PermissionKey;
  readonly group: PermissionGroupId;
  readonly title: string;
  readonly description: string;
}

export interface PermissionGroupMeta {
  readonly id: PermissionGroupId;
  readonly label: string;
  readonly description: string;
}

export const ALL_PERMISSION_KEYS: readonly PermissionKey[] = [
  "org.settings",
  "org.members",
  "org.audit",
  "apps.personal",
  "apps.team.publish",
  "apps.approve",
  "mcp.token",
  "skills.read",
  "skills.propose",
  "git.manage",
  "ontology.read",
  "ontology.propose",
  "ontology.write",
  "chat.use",
  "bots.personal",
  "bots.org.manage",
];

export const PERMISSION_KEY_SET: ReadonlySet<string> = new Set<string>(ALL_PERMISSION_KEYS);

export const SYSTEM_ROLE_IDS = {
  owner: "00000000-0000-4000-8000-000000000001",
  admin: "00000000-0000-4000-8000-000000000002",
  member: "00000000-0000-4000-8000-000000000003",
} as const;

export const DEFAULT_MEMBER_PERMISSIONS: readonly PermissionKey[] = [
  "apps.personal",
  "mcp.token",
  "skills.read",
  "skills.propose",
  "ontology.read",
  "ontology.propose",
  "chat.use",
  "bots.personal",
];

/**
 * UI B안(4개 그룹) 토글 목록: 조직 · 메시지 · 피드 · 앱 · AI · 온톨로지
 */
export const PERMISSION_GROUPS: readonly PermissionGroupMeta[] = [
  { id: "org", label: "조직", description: "워크스페이스 설정, 멤버·역할·팀, 감사 로그, Git 연동" },
  { id: "collab", label: "메시지 · 피드", description: "통합 채팅, 개인 봇, 조직 공용 봇 운영" },
  { id: "apps", label: "앱 · AI", description: "개인·팀 앱 게시, SSO/MCP 승인, 토큰 및 스킬" },
  { id: "ontology", label: "온톨로지", description: "조직 지식 허브 조회, 변경 제안, 직접 편집" },
];

export const PERMISSION_DEFINITIONS: readonly PermissionDefinition[] = [
  {
    key: "org.settings",
    group: "org",
    title: "워크스페이스 설정",
    description: "회사 브랜딩, SMTP, 로그인 2FA, 기본 LLM 프로바이더를 관리합니다.",
  },
  {
    key: "org.members",
    group: "org",
    title: "멤버 · 역할 · 팀 관리",
    description: "멤버 초대·상태 변경·AI 한도, 역할 권한 스위치, 팀 트리를 편집합니다.",
  },
  {
    key: "org.audit",
    group: "org",
    title: "감사 로그 조회",
    description: "보안·OAuth 이벤트와 외부 MCP 호출 감사 기록을 확인합니다.",
  },
  {
    key: "git.manage",
    group: "org",
    title: "Git 연동 관리",
    description: "GitHub·GitLab·Gitea 연결과 저장소 자동 감지를 관리합니다.",
  },
  {
    key: "chat.use",
    group: "collab",
    title: "메시지 사용",
    description: "팀원 DM, 그룹 채팅, 알림·멘션을 사용합니다.",
  },
  {
    key: "bots.personal",
    group: "collab",
    title: "개인 전담 봇",
    description: "1:1 개인 AI 비서의 지침, 기억, 도구를 설정하고 대화합니다.",
  },
  {
    key: "bots.org.manage",
    group: "collab",
    title: "조직 봇 관리",
    description: "전사 공용 AI 봇을 생성·수정하고 접근 역할을 지정합니다.",
  },
  {
    key: "apps.personal",
    group: "apps",
    title: "개인 URL 앱 추가",
    description: "나만 보는 외부 URL 미니앱을 개인 워크스페이스에 추가합니다.",
  },
  {
    key: "apps.team.publish",
    group: "apps",
    title: "팀 공유 URL 앱 게시",
    description: "무인증 URL 미니앱을 팀 전체에 게시하고 공유합니다.",
  },
  {
    key: "apps.approve",
    group: "apps",
    title: "정식 SSO · MCP 앱 승인",
    description: "OAuth 2.0 인앱 설치, 권한 스코프 변경 재승인, 접근 역할을 제어합니다.",
  },
  {
    key: "mcp.token",
    group: "apps",
    title: "MCP 액세스 토큰 발급",
    description: "로컬 코딩 에이전트 연동용 개인 액세스 토큰(PAT)을 발급합니다.",
  },
  {
    key: "skills.read",
    group: "apps",
    title: "스킬 · 가이드 조회",
    description: "조직 스킬과 개발 가이드를 탐색하고 프로젝트에 동기화합니다.",
  },
  {
    key: "skills.propose",
    group: "apps",
    title: "스킬 역기여 제안",
    description: "로컬에서 개선한 스킬을 조직 표준 변경 제안으로 제출합니다.",
  },
  {
    key: "ontology.read",
    group: "ontology",
    title: "온톨로지 조회",
    description: "제품, 정책, 인프라 지식과 영향도 관계를 조회합니다.",
  },
  {
    key: "ontology.propose",
    group: "ontology",
    title: "온톨로지 변경 제안",
    description: "지식 항목의 수정·추가를 검토 요청으로 제안합니다.",
  },
  {
    key: "ontology.write",
    group: "ontology",
    title: "온톨로지 직접 편집 · 승인",
    description: "지식 항목을 직접 수정하거나 제안된 변경을 승인합니다.",
  },
];

export function derivePrimarySystemRole(roleSlugs: ReadonlyArray<string>): "owner" | "admin" | "member" {
  const set = new Set(roleSlugs);
  if (set.has("owner")) return "owner";
  if (set.has("admin")) return "admin";
  return "member";
}

export function normalizePermissions(raw: ReadonlyArray<string>): PermissionKey[] {
  const result = new Set<PermissionKey>();
  for (const key of raw) {
    if (PERMISSION_KEY_SET.has(key)) {
      result.add(key as PermissionKey);
    }
  }
  return Array.from(result);
}
