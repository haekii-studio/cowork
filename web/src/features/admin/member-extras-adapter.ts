export interface MemberExtras {
  phone: string;
  birthDate: string;
  note: string;
}

const EXTRAS_KEY_PREFIX = "coop:member:extras:";
const INVITE_TEAM_KEY = "coop:invite:team-hints";

const EMPTY_EXTRAS: MemberExtras = {
  phone: "",
  birthDate: "",
  note: "",
};

/**
 * ADR-0010 §5 하이브리드 전략에 따른 멤버 v2 선택 필드 임시 어댑터.
 * 백엔드 컬럼 추가 전까지 전화번호 · 생년월일 · 메모와 초대 팀 힌트를 브라우저에 저장합니다.
 */
export function loadMemberExtras(userId: string): MemberExtras {
  try {
    const raw = window.localStorage.getItem(`${EXTRAS_KEY_PREFIX}${userId}`);
    if (!raw) return { ...EMPTY_EXTRAS };
    const parsed = JSON.parse(raw) as Partial<MemberExtras>;
    return {
      phone: typeof parsed.phone === "string" ? parsed.phone : "",
      birthDate: typeof parsed.birthDate === "string" ? parsed.birthDate : "",
      note: typeof parsed.note === "string" ? parsed.note : "",
    };
  } catch {
    return { ...EMPTY_EXTRAS };
  }
}

export function saveMemberExtras(userId: string, extras: MemberExtras): void {
  try {
    window.localStorage.setItem(`${EXTRAS_KEY_PREFIX}${userId}`, JSON.stringify(extras));
  } catch {
    // 저장소 한도 초과 등 환경 제한 시 무시합니다.
  }
}

function readInviteTeamMap(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(INVITE_TEAM_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function loadInviteTeamHint(email: string): string {
  const key = email.trim().toLowerCase();
  return readInviteTeamMap()[key] ?? "";
}

export function saveInviteTeamHint(email: string, teamId: string): void {
  const key = email.trim().toLowerCase();
  if (!key) return;
  try {
    const map = readInviteTeamMap();
    if (teamId) {
      map[key] = teamId;
    } else {
      delete map[key];
    }
    window.localStorage.setItem(INVITE_TEAM_KEY, JSON.stringify(map));
  } catch {
    // 저장소 한도 초과 등 환경 제한 시 무시합니다.
  }
}
