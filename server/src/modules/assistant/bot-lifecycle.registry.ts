/**
 * messaging 등 상위 컨텍스트가 에이전트 삭제 직후 해당 봇과의 1:1 DM 방을
 * 영구 정리하기 위해 등록하는 확장 SPI 레지스트리입니다.
 * assistant는 상위 컨텍스트를 import하지 않고 이 레지스트리 계약만 공개합니다.
 */
export class BotLifecycleRegistry {
  private readonly hooks: BotLifecycleHook[] = [];

  register(hook: BotLifecycleHook): void {
    if (!this.hooks.includes(hook)) {
      this.hooks.push(hook);
    }
  }

  async notifyDeleted(event: BotDeletedEvent): Promise<void> {
    if (this.hooks.length === 0) return;
    for (const hook of this.hooks) {
      try {
        await hook.onBotDeleted(event);
      } catch {
        // 후속 정리 훅 실패가 에이전트 삭제 응답을 깨뜨리지 않도록 격리합니다.
      }
    }
  }
}

export interface BotDeletedEvent {
  botId: string;
  deletedByUserId: string;
}

export interface BotLifecycleHook {
  onBotDeleted(event: BotDeletedEvent): Promise<void>;
}
