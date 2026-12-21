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
    label: "내 프로필 · 그룹 정보 읽기",
    description: "이름, 이메일, 역할과 소속 그룹 목록을 확인합니다.",
    icon: "user",
  },
  {
    scope: "notifications:write",
    label: "Co-op 통합 알림 발송",
    description: "구성원이나 그룹에게 알림과 딥링크를 보냅니다.",
    icon: "bell",
  },
  {
    scope: "files:read",
    label: "이 앱의 첨부 파일 읽기",
    description: "이 인앱에 업로드된 파일과 문서를 조회합니다.",
    icon: "folder",
  },
  {
    scope: "files:write",
    label: "이 앱의 첨부 파일 업로드 · 삭제",
    description: "이 인앱 전용 격리 저장소에 파일을 올리거나 삭제합니다.",
    icon: "upload",
  },
  {
    scope: "ontology:read",
    label: "조직 지식 허브 읽기",
    description: "회사 제품, 정책, 용어 등 온톨로지 정보를 조회합니다.",
    icon: "layers",
  },
];

export const OAUTH_SCOPE_MAP: Readonly<Record<OAuthScope, OAuthScopeMeta>> =
  Object.fromEntries(OAUTH_SCOPE_LIST.map((item) => [item.scope, item])) as Record<
    OAuthScope,
    OAuthScopeMeta
  >;
