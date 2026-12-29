import { Inject, Injectable, Logger, type OnApplicationBootstrap } from "@nestjs/common";
import { getEnv } from "../../../shared/config/env";
import { AssistantService } from "../application/chat/assistant.service";

/**
 * 앱 기동 시(기존 DB 포함) 기본 에이전트 2종(시스템 도우미 · 빌더 도우미)을 멱등 보장합니다.
 * 최초 설치 직후 활성 계정이 아직 없으면 조용히 건너뛰고, 소유자 생성/로그인 시점에 다시 보장합니다.
 */
@Injectable()
export class SystemAgentsBootstrapRunner implements OnApplicationBootstrap {
  private readonly logger = new Logger(SystemAgentsBootstrapRunner.name);

  constructor(@Inject(AssistantService) private readonly assistantService: AssistantService) {}

  async onApplicationBootstrap(): Promise<void> {
    if (getEnv().NODE_ENV === "test") {
      return;
    }
    try {
      const ensured = await this.assistantService.ensureSystemAgents();
      if (ensured) {
        this.logger.log(
          `기본 에이전트 2종을 확인했습니다: ${ensured.systemHelper.name}, ${ensured.builderHelper.name}`,
        );
      }
    } catch (err) {
      this.logger.warn(
        `기본 에이전트 2종 부트스트랩을 건너뛰었습니다 (마이그레이션 미실행 또는 DB 연결 불가): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }
}
