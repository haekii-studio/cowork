import { Controller, Get, Inject, ServiceUnavailableException } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Pool } from "pg";
import { PG_POOL_TOKEN } from "../persistence/database.tokens";

@ApiTags("health")
@Controller("api/v1/health")
export class HealthController {
  constructor(@Inject(PG_POOL_TOKEN) private readonly pool: Pool) {}

  @Get()
  @ApiOperation({ summary: "서버 및 데이터베이스 상태 확인" })
  @ApiOkResponse({
    schema: {
      type: "object",
      properties: { status: { type: "string", example: "UP" } },
      required: ["status"],
    },
  })
  async getHealth(): Promise<{ status: "UP" }> {
    try {
      await this.pool.query("SELECT 1");
    } catch {
      throw new ServiceUnavailableException("데이터베이스 연결 확인에 실패했습니다.");
    }
    return { status: "UP" };
  }
}
