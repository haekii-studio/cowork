import type { PermissionKey } from "./domain/role/permission-key";
import type { UserRole } from "./identity.facade";

/**
 * messaging 등 상위 컨텍스트가 최초 소유자 설정 · 로그인 · 초대 수락 직후
 * 선제 온보딩 DM을 보내기 위해 등록하는 확장 SPI 레지스트리입니다.
 * identity는 상위 컨텍스트를 import하지 않고 이 레지스트리 계약만 공개합니다.
 */
export class UserOnboardingRegistry {
  private readonly hooks: UserOnboardingHook[] = [];

  register(hook: UserOnboardingHook): void {
    if (!this.hooks.includes(hook)) {
      this.hooks.push(hook);
    }
  }

  async notify(event: UserOnboardingEvent): Promise<void> {
    if (this.hooks.length === 0) return;
    for (const hook of this.hooks) {
      try {
        await hook.onUserAuthenticated(event);
      } catch {
        // 온보딩 훅 실패가 인증·초대 수락 본 흐름을 중단시키지 않도록 격리합니다.
      }
    }
  }
}

export interface UserOnboardingEvent {
  userId: string;
  email: string;
  displayName: string;
  role: UserRole;
  roleNames: string[];
  permissions: PermissionKey[];
  trigger: "initial_setup" | "login" | "invitation_accepted";
}

export interface UserOnboardingHook {
  onUserAuthenticated(event: UserOnboardingEvent): Promise<void>;
}
