import type { AvatarArtStyle, PresenceStatus } from "@/shared/api/types";
import type { IconName } from "@/shared/ui/icon";

export type ProfileCardKind = "member" | "agent";

export type ProfileCardPresence = PresenceStatus | "active" | "inactive" | "invited";

export type ProfileCardBadgeColor =
  | "neutral"
  | "brand"
  | "info"
  | "success"
  | "warning"
  | "danger";

export interface ProfileCardBadgeItem {
  label: string;
  color?: ProfileCardBadgeColor;
}

export interface ProfileCardMetaItem {
  label: string;
  value: string;
  icon?: IconName;
}

/**
 * 공용 프로필 카드(K-1 / PR-1 / PR-1M)가 표시할 사람 멤버 또는 AI 에이전트 정보입니다.
 */
export interface ProfileCardProfile {
  /** 대상 구분: 사람 멤버("member") 또는 AI 에이전트("agent") */
  kind: ProfileCardKind;
  /** 고유 식별자(크루 아바타 시드 겸용) */
  id: string;
  /** 표시 이름 */
  name: string;
  /** 보조 핸들(예: @handle 또는 슬러그) */
  handle?: string | null;
  /** 이메일 주소 */
  email?: string | null;
  /** 역할 라벨(예: 소유자, 관리자, 멤버, 빌더) */
  roleLabel?: string | null;
  /** 역할 배지 색(미지정 시 기본 무채색) */
  roleColor?: ProfileCardBadgeColor;
  /** 소속 팀 이름(멤버) 또는 실행 엔진/범위(에이전트) */
  teamLabel?: string | null;
  /** 소속 팀 슬러그(@slug) */
  teamSlug?: string | null;
  /** 직함·타이틀 */
  title?: string | null;
  /** 한 줄 소개 또는 설명 */
  description?: string | null;
  /** 현재 상태 키 */
  status?: ProfileCardPresence | null;
  /** 상태 메시지(예: "회의 중") */
  statusMessage?: string | null;
  /** 상태 라벨 직접 지정(미지정 시 status 기준 기본 한국어 라벨) */
  statusLabel?: string | null;
  /** 현재 사용자 본인 여부 */
  isSelf?: boolean;
  /** 업로드된 아바타 이미지 URL */
  avatarUrl?: string | null;
  /** 아바타 이미지 지배적 색상 */
  avatarDominantColor?: string | null;
  /** 크루 아바타 모양(멤버: Bite Crew / 에이전트: Glyph Crew) */
  avatarShape?: string | null;
  /** 크루 아바타 배경색(HEX 또는 레거시 키) */
  avatarColor?: string | null;
  /** 크루 아바타 아트 스타일 */
  avatarStyle?: AvatarArtStyle | "pixel" | string | null;
  /** 추가 배지 목록 */
  badges?: ReadonlyArray<ProfileCardBadgeItem>;
  /** 추가 메타 정보 행 목록 */
  meta?: ReadonlyArray<ProfileCardMetaItem>;
}

export interface ProfileCardAction {
  id: string;
  label: string;
  icon?: IconName;
  color?: ProfileCardBadgeColor;
  variant?: "accent" | "filled" | "outlined" | "filled-outlined" | "plain";
  disabled?: boolean;
  loading?: boolean;
  href?: string;
  onClick?: () => void;
}
