import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { CLOCK_TOKEN, type Clock } from "../../../../shared/domain/clock";
import { TX_MANAGER_TOKEN } from "../../../../shared/persistence/database.tokens";
import type { TxManager } from "../../../../shared/persistence/tx-manager";
import { subscribeSessionRevoked } from "../../../../shared/security/session-revocation.bus";
import {
  PUSH_SUBSCRIPTION_REPOSITORY_TOKEN,
  type PushSubscriptionRepository,
} from "../../domain/push/push-subscription.repository";

/**
 * 로그아웃·원격 세션 폐기 시 해당 세션에 묶인 푸시 구독을 자동으로 폐기(revoked)합니다.
 */
@Injectable()
export class PushSessionRevocationListener implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PushSessionRevocationListener.name);
  private unsubscribe: (() => void) | null = null;

  constructor(
    @Inject(TX_MANAGER_TOKEN) private readonly tx: TxManager,
    @Inject(CLOCK_TOKEN) private readonly clock: Clock,
    @Inject(PUSH_SUBSCRIPTION_REPOSITORY_TOKEN)
    private readonly repo: PushSubscriptionRepository,
  ) {}

  onModuleInit(): void {
    this.unsubscribe = subscribeSessionRevoked((event) => {
      void this.tx
        .inWriteTx(() => this.repo.revokeBySession(event.userId, event.sessionId, this.clock.now()))
        .catch((err: unknown) => {
          this.logger.warn(
            `세션 폐기 연동 푸시 구독 해지 실패: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
    });
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }
}
