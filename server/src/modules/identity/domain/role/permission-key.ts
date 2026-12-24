export type PermissionKey =
  | "settings.read"
  | "settings.manage"
  | "directory.read"
  | "directory.manage"
  | "roles.read"
  | "roles.manage"
  | "audit.read"
  | "agents.use"
  | "agents.manage"
  | "apps.use"
  | "apps.publish"
  | "apps.approve"
  | "knowledge.read"
  | "knowledge.propose"
  | "knowledge.write";

export type BillingSource = "org" | "personal";

export type PermissionDomainId =
  | "settings"
  | "directory"
  | "roles"
  | "audit"
  | "agents"
  | "apps"
  | "knowledge";

export type PermissionGroupId = "org" | "collab" | "apps" | "ontology";

export interface PermissionLevelMeta {
  readonly id: string;
  readonly label: string;
  readonly keys: readonly PermissionKey[];
  readonly tier: 0 | 1 | 2 | 3;
}

export interface PermissionDomainMeta {
  readonly id: PermissionDomainId;
  readonly label: string;
  readonly description: string;
  readonly icon: string;
  readonly levels: readonly PermissionLevelMeta[];
}

export interface PermissionDefinition {
  readonly key: PermissionKey;
  readonly group: PermissionGroupId;
  readonly domain: PermissionDomainId;
  readonly title: string;
  readonly description: string;
  readonly implies: readonly PermissionKey[];
}

export interface PermissionGroupMeta {
  readonly id: PermissionGroupId;
  readonly label: string;
  readonly description: string;
}

export const ALL_PERMISSION_KEYS: readonly PermissionKey[] = [
  "settings.read",
  "settings.manage",
  "directory.read",
  "directory.manage",
  "roles.read",
  "roles.manage",
  "audit.read",
  "agents.use",
  "agents.manage",
  "apps.use",
  "apps.publish",
  "apps.approve",
  "knowledge.read",
  "knowledge.propose",
  "knowledge.write",
];

export const PERMISSION_KEY_SET: ReadonlySet<string> = new Set<string>(ALL_PERMISSION_KEYS);

/**
 * 상위 행위 권한이 자동으로 포함하는 하위 권한 종속 그래프.
 * 조회 없이 관리만 켜진 모순 상태를 도메인 계층에서 원천 차단합니다.
 */
export const PERMISSION_IMPLIES: Readonly<Record<PermissionKey, readonly PermissionKey[]>> = {
  "settings.read": [],
  "settings.manage": ["settings.read"],
  "directory.read": [],
  "directory.manage": ["directory.read"],
  "roles.read": [],
  "roles.manage": ["roles.read"],
  "audit.read": [],
  "agents.use": [],
  "agents.manage": ["agents.use"],
  "apps.use": [],
  "apps.publish": ["apps.use"],
  "apps.approve": ["apps.publish", "apps.use"],
  "knowledge.read": [],
  "knowledge.propose": ["knowledge.read"],
  "knowledge.write": ["knowledge.propose", "knowledge.read"],
};

/**
 * 기존 16종 레거시 권한 키를 7도메인 15키 표준으로 무손실 매핑합니다.
 */
export const LEGACY_PERMISSION_MAP: Readonly<Record<string, readonly PermissionKey[]>> = {
  "org.settings": ["settings.read", "settings.manage"],
  "org.members": ["directory.read", "directory.manage", "roles.read", "roles.manage"],
  "org.audit": ["audit.read"],
  "git.manage": ["settings.read", "settings.manage"],
  "chat.use": ["agents.use"],
  "bots.personal": ["agents.use"],
  "bots.org.manage": ["agents.use", "agents.manage"],
  "apps.personal": ["apps.use"],
  "mcp.token": ["apps.use"],
  "apps.team.publish": ["apps.use", "apps.publish"],
  "apps.approve": ["apps.use", "apps.publish", "apps.approve"],
  "skills.read": ["knowledge.read"],
  "ontology.read": ["knowledge.read"],
  "skills.propose": ["knowledge.read", "knowledge.propose"],
  "ontology.propose": ["knowledge.read", "knowledge.propose"],
  "ontology.write": ["knowledge.read", "knowledge.propose", "knowledge.write"],
};

export const SYSTEM_ROLE_IDS = {
  owner: "00000000-0000-4000-8000-000000000001",
  admin: "00000000-0000-4000-8000-000000000002",
  member: "00000000-0000-4000-8000-000000000003",
} as const;

export const DEFAULT_MEMBER_PERMISSIONS: readonly PermissionKey[] = [
  "agents.use",
  "apps.use",
  "knowledge.read",
  "knowledge.propose",
];

export const ADMIN_ACCESS_PERMISSIONS: readonly PermissionKey[] = [
  "settings.read",
  "directory.read",
  "roles.read",
  "audit.read",
  "agents.manage",
];

/**
 * UI v2 7도메인 × 행위 수준 단계형 권한 카탈로그.
 * 역할 상세 화면과 비교표 매트릭스의 단일 원천(Single Source of Truth)입니다.
 */
export const PERMISSION_DOMAINS: readonly PermissionDomainMeta[] = [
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

export const PERMISSION_GROUPS: readonly PermissionGroupMeta[] = [
  { id: "org", label: "워크스페이스 · 시스템", description: "설정, 멤버·팀, 역할, 감사 로그" },
  { id: "collab", label: "에이전트 · 협업", description: "메시지, 개인/공용 에이전트, AI 키" },
  { id: "apps", label: "앱 · MCP", description: "개인 앱·PAT, 팀 게시, SSO 승인" },
  { id: "ontology", label: "온톨로지 · 스킬", description: "조직 지식, 스킬, 가이드" },
];

export const PERMISSION_DEFINITIONS: readonly PermissionDefinition[] = [
  {
    key: "settings.read",
    group: "org",
    domain: "settings",
    title: "워크스페이스 설정 조회",
    description: "브랜딩, 메일, 스토리지, Git 연동 설정을 읽기 전용으로 확인해요.",
    implies: PERMISSION_IMPLIES["settings.read"],
  },
  {
    key: "settings.manage",
    group: "org",
    domain: "settings",
    title: "워크스페이스 설정 관리",
    description: "브랜딩, 메일, 스토리지, Git 연동 설정을 변경하고 테스트해요.",
    implies: PERMISSION_IMPLIES["settings.manage"],
  },
  {
    key: "directory.read",
    group: "org",
    domain: "directory",
    title: "멤버 · 팀 조회",
    description: "멤버 목록·상세, 초대 현황, 팀 계층을 조회해요.",
    implies: PERMISSION_IMPLIES["directory.read"],
  },
  {
    key: "directory.manage",
    group: "org",
    domain: "directory",
    title: "멤버 · 팀 관리",
    description: "멤버 초대·상태 변경·프로필 수정과 팀 구조 편집을 수행해요.",
    implies: PERMISSION_IMPLIES["directory.manage"],
  },
  {
    key: "roles.read",
    group: "org",
    domain: "roles",
    title: "역할 · 권한 조회",
    description: "역할 목록, 영역별 권한 비교표, 배정 멤버를 조회해요.",
    implies: PERMISSION_IMPLIES["roles.read"],
  },
  {
    key: "roles.manage",
    group: "org",
    domain: "roles",
    title: "역할 · 권한 관리",
    description: "역할 생성·편집·삭제와 멤버 역할 배정을 수행해요.",
    implies: PERMISSION_IMPLIES["roles.manage"],
  },
  {
    key: "audit.read",
    group: "org",
    domain: "audit",
    title: "감사 로그 조회",
    description: "보안, 로그인, 외부 MCP 호출 감사 기록을 열람해요.",
    implies: PERMISSION_IMPLIES["audit.read"],
  },
  {
    key: "agents.use",
    group: "collab",
    domain: "agents",
    title: "에이전트 · 협업 사용",
    description: "메시지, 알림, 개인 전담 에이전트를 사용해요.",
    implies: PERMISSION_IMPLIES["agents.use"],
  },
  {
    key: "agents.manage",
    group: "collab",
    domain: "agents",
    title: "에이전트 · AI 키 관리",
    description: "워크스페이스 공용 에이전트, 실행 엔진, AI 키와 기본 모델을 관리해요.",
    implies: PERMISSION_IMPLIES["agents.manage"],
  },
  {
    key: "apps.use",
    group: "apps",
    domain: "apps",
    title: "개인 앱 · MCP 토큰 사용",
    description: "개인 URL 미니앱을 추가하고 로컬 MCP 토큰(PAT)을 발급해요.",
    implies: PERMISSION_IMPLIES["apps.use"],
  },
  {
    key: "apps.publish",
    group: "apps",
    domain: "apps",
    title: "팀 공유 앱 게시",
    description: "무인증 URL 미니앱을 팀 전체에 게시하고 수정해요.",
    implies: PERMISSION_IMPLIES["apps.publish"],
  },
  {
    key: "apps.approve",
    group: "apps",
    domain: "apps",
    title: "정식 앱 · SSO 승인",
    description: "OAuth 2.0 인앱 설치와 스코프 변경 재승인을 처리해요.",
    implies: PERMISSION_IMPLIES["apps.approve"],
  },
  {
    key: "knowledge.read",
    group: "ontology",
    domain: "knowledge",
    title: "온톨로지 · 스킬 조회",
    description: "조직 지식, 스킬, 개발 가이드를 조회하고 동기화해요.",
    implies: PERMISSION_IMPLIES["knowledge.read"],
  },
  {
    key: "knowledge.propose",
    group: "ontology",
    domain: "knowledge",
    title: "온톨로지 · 스킬 제안",
    description: "지식과 스킬 수정 제안을 검토 요청으로 제출해요.",
    implies: PERMISSION_IMPLIES["knowledge.propose"],
  },
  {
    key: "knowledge.write",
    group: "ontology",
    domain: "knowledge",
    title: "온톨로지 · 스킬 편집 · 승인",
    description: "지식과 스킬을 직접 편집하고 제안된 변경을 승인해요.",
    implies: PERMISSION_IMPLIES["knowledge.write"],
  },
];

export function derivePrimarySystemRole(roleSlugs: ReadonlyArray<string>): "owner" | "admin" | "member" {
  const set = new Set(roleSlugs);
  if (set.has("owner")) return "owner";
  if (set.has("admin")) return "admin";
  return "member";
}

/**
 * 레거시 16종 키를 새 15키로 매핑하고 implies 하위 권한을 자동 전개합니다.
 */
export function normalizePermissions(raw: ReadonlyArray<string>): PermissionKey[] {
  const result = new Set<PermissionKey>();

  const addWithImplies = (key: PermissionKey): void => {
    result.add(key);
    for (const implied of PERMISSION_IMPLIES[key]) {
      result.add(implied);
    }
  };

  for (const rawKey of raw) {
    if (PERMISSION_KEY_SET.has(rawKey)) {
      addWithImplies(rawKey as PermissionKey);
      continue;
    }
    const mapped = LEGACY_PERMISSION_MAP[rawKey];
    if (mapped) {
      for (const nextKey of mapped) {
        addWithImplies(nextKey);
      }
    }
  }

  return ALL_PERMISSION_KEYS.filter((key) => result.has(key));
}
