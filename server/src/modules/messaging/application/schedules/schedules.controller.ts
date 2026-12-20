import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import { AuthGuard, CurrentPrincipal, type AuthPrincipal } from "../../../identity";
import { CreateBotScheduleRequest, UpdateBotScheduleRequest } from "../messaging.requests";
import type { BotScheduleView, ChatMessageView } from "../messaging.views";
import { SchedulesService } from "./schedules.service";

@ApiTags("messaging")
@Controller("api/v1/messages/rooms/:roomId/schedules")
@UseGuards(AuthGuard)
export class SchedulesController {
  constructor(@Inject(SchedulesService) private readonly schedulesService: SchedulesService) {}

  @Get()
  @ApiOperation({ summary: "대화방에 등록된 봇 자율 일정 목록 조회" })
  list(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
  ): Promise<BotScheduleView[]> {
    return this.schedulesService.listSchedules(principal, roomId);
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: "대화방에 봇 자율 일정 등록 (once / 5필드 cron)" })
  create(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
    @ValidatedBody(CreateBotScheduleRequest) body: CreateBotScheduleRequest,
  ): Promise<BotScheduleView> {
    return this.schedulesService.createSchedule(principal, roomId, body);
  }

  @Patch(":scheduleId")
  @ApiOperation({ summary: "봇 자율 일정 수정 또는 활성/일시중지 토글" })
  update(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
    @Param("scheduleId") scheduleId: string,
    @ValidatedBody(UpdateBotScheduleRequest) body: UpdateBotScheduleRequest,
  ): Promise<BotScheduleView> {
    return this.schedulesService.updateSchedule(principal, roomId, scheduleId, body);
  }

  @Delete(":scheduleId")
  @HttpCode(204)
  @ApiOperation({ summary: "봇 자율 일정 삭제" })
  remove(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
    @Param("scheduleId") scheduleId: string,
  ): Promise<void> {
    return this.schedulesService.deleteSchedule(principal, roomId, scheduleId);
  }

  @Post(":scheduleId/run-now")
  @HttpCode(200)
  @ApiOperation({ summary: "등록된 봇 자율 일정 즉시 시험 실행" })
  runNow(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
    @Param("scheduleId") scheduleId: string,
  ): Promise<{ schedule: BotScheduleView; message: ChatMessageView | null }> {
    return this.schedulesService.runNow(principal, roomId, scheduleId);
  }
}
