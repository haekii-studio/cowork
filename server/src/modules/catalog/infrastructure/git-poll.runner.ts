import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { GitConnectionService } from "../application/git-connection/git-connection.service";

/**
 * 방화벽 등으로 인바운드 웹훅을 받지 못하는 사내 환경을 위해
 * 연결된 Git 저장소의 최신 커밋(ETag)을 주기적으로 가볍게 확인하는 백그라운드 러너입니다.
 */
@Injectable()
export class GitPollRunner implements OnModuleInit, OnModuleDestroy {
  private static readonly CHECK_INTERVAL_MS = 60_000;

  private readonly logger = new Logger(GitPollRunner.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(GitConnectionService)
    private readonly gitConnectionService: GitConnectionService,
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
      return await this.gitConnectionService.pollDueRepositories();
    } catch (err) {
      this.logger.warn(
        `Git 저장소 폴링 중 오류 발생: ${err instanceof Error ? err.message : String(err)}`,
      );
      return 0;
    } finally {
      this.running = false;
    }
  }
}
