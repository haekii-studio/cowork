import { Controller, Get } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";

@ApiTags("health")
@Controller("api/v1/health")
export class HealthController {
  @Get()
  @ApiOperation({ summary: "서버 상태 확인" })
  @ApiOkResponse({
    schema: {
      type: "object",
      properties: { status: { type: "string", example: "UP" } },
      required: ["status"],
    },
  })
  getHealth(): { status: "UP" } {
    return { status: "UP" };
  }
}
