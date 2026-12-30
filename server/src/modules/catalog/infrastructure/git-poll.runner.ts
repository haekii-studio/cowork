import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { PluginSyncService } from "../application/git-connection/plugin-sync.service";

/**
 * 방화벽 등으로 인바운드 웹훅을 받지 못하는 사내 환경을 위해
 * 활성 Git 저장소와 공개 URL/인덱스 소스를 주기적으로 가볍게 폴링하는 백그라운드 러너입니다.
 */
@Injectable()
export class GitPollRunner implements OnModuleInit, OnModuleDestroy {
  private static readonly CHECK_INTERVAL_MS = 60_000;

  private readonly logger = new Logger(GitPollRunner.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(PluginSyncService)
    private readonly syncService: PluginSyncService,
  ) {}

  onModuleInit(): void {
    if (
      process.env.NODE_ENV === "test" ||
      process.env.COWORK_DISABLE_SCHEDULER === "1" ||
      process.env.COOP_DISABLE_SCHEDULER === "1" ||
      process.env.DEN_DISABLE_SCHEDULER === "1"
    ) {
      return;
    }
    this.timer = setInterval(() => {
      void this.tick();
    }, GitPollRunner.CHECK_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      return await this.syncService.pollDueSources();
    } catch (err) {
      this.logger.warn(
        `Git/공개 소스 폴링 중 오류 발생: ${err instanceof Error ? err.message : String(err)}`,
      );
      return 0;
    } finally {
      this.running = false;
    }
  }
}
