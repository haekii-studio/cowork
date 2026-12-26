import { Inject, Injectable, Logger, type OnApplicationBootstrap } from "@nestjs/common";
import { getEnv } from "../../../shared/config/env";
import { AuthService } from "../application/auth/auth.service";

@Injectable()
export class BootstrapOwnerRunner implements OnApplicationBootstrap {
  private readonly logger = new Logger(BootstrapOwnerRunner.name);

  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  async onApplicationBootstrap(): Promise<void> {
    const env = getEnv();
    if (env.NODE_ENV === "test") {
      return;
    }
    try {
      await this.authService.bootstrapInitialOwnerIfEmpty({
        email: env.COWORK_BOOTSTRAP_ADMIN_EMAIL,
        password: env.COWORK_BOOTSTRAP_ADMIN_PASSWORD,
        displayName: env.COWORK_BOOTSTRAP_ADMIN_NAME,
      });
    } catch (err) {
      this.logger.warn(
        `초기 Owner 부트스트랩을 건너뛰었습니다 (마이그레이션 미실행 또는 DB 연결 불가): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }
}
