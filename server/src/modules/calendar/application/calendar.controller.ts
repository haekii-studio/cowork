import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Patch,
  Post,
  Put,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { FastifyReply } from "fastify";
import {
  ValidatedBody,
  ValidatedParam,
  ValidatedQuery,
} from "../../../shared/web/zod-validation";
import { AuthGuard, CurrentPrincipal, type AuthPrincipal } from "../../identity";
import {
  calendarIdParamSchema,
  CreateCalendarEventRequest,
  CreateCalendarRequest,
  DeleteCalendarEventQuery,
  eventIdParamSchema,
  ExportCalendarIcsQuery,
  ImportCalendarIcsRequest,
  ListCalendarEventsQuery,
  UpdateCalendarEventRequest,
  UpdateCalendarRequest,
  UpdateLayerPrefsRequest,
  UpdateRsvpRequest,
} from "./calendar.requests";
import { CalendarService } from "./calendar.service";
import type {
  CalendarEventOccurrenceView,
  CalendarView,
  ImportCalendarIcsResultView,
} from "./calendar.views";

@ApiTags("calendar")
@Controller("api/v1/calendar")
@UseGuards(AuthGuard)
export class CalendarController {
  constructor(@Inject(CalendarService) private readonly service: CalendarService) {}

  @Get("calendars")
  @ApiOperation({ summary: "접근 가능한 캘린더 레이어 목록 조회 (기본 캘린더 자동 보장)" })
  listCalendars(@CurrentPrincipal() principal: AuthPrincipal): Promise<{ items: CalendarView[] }> {
    return this.service.listCalendars(principal);
  }

  @Post("calendars")
  @HttpCode(201)
  @ApiOperation({ summary: "워크스페이스·팀·개인 캘린더 생성" })
  createCalendar(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateCalendarRequest) body: CreateCalendarRequest,
  ): Promise<CalendarView> {
    return this.service.createCalendar(principal, body);
  }

  @Patch("calendars/:calendarId")
  @HttpCode(200)
  @ApiOperation({ summary: "캘린더 정보 수정" })
  updateCalendar(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedParam("calendarId", calendarIdParamSchema) calendarId: string,
    @ValidatedBody(UpdateCalendarRequest) body: UpdateCalendarRequest,
  ): Promise<CalendarView> {
    return this.service.updateCalendar(principal, calendarId, body);
  }

  @Delete("calendars/:calendarId")
  @HttpCode(204)
  @ApiOperation({ summary: "캘린더 삭제 (기본·외부 캘린더 제외)" })
  async deleteCalendar(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedParam("calendarId", calendarIdParamSchema) calendarId: string,
  ): Promise<void> {
    await this.service.deleteCalendar(principal, calendarId);
  }

  @Put("layers/prefs")
  @HttpCode(200)
  @ApiOperation({ summary: "사용자별 캘린더 레이어 표시 여부·색상 설정 저장" })
  updateLayerPrefs(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(UpdateLayerPrefsRequest) body: UpdateLayerPrefsRequest,
  ): Promise<{ items: CalendarView[] }> {
    return this.service.updateLayerPrefs(principal, body);
  }

  @Get("events")
  @ApiOperation({ summary: "기간별 일정 조회 (반복 전개 · 공휴일 · 동료 일정 겹쳐보기)" })
  listEvents(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedQuery(ListCalendarEventsQuery) query: ListCalendarEventsQuery,
  ): Promise<{ items: CalendarEventOccurrenceView[] }> {
    return this.service.listEvents(principal, query);
  }

  @Post("events")
  @HttpCode(201)
  @ApiOperation({ summary: "일정 생성" })
  createEvent(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateCalendarEventRequest) body: CreateCalendarEventRequest,
  ): Promise<CalendarEventOccurrenceView> {
    return this.service.createEvent(principal, body);
  }

  @Patch("events/:eventId")
  @HttpCode(200)
  @ApiOperation({ summary: "일정 수정" })
  updateEvent(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedParam("eventId", eventIdParamSchema) eventId: string,
    @ValidatedBody(UpdateCalendarEventRequest) body: UpdateCalendarEventRequest,
  ): Promise<CalendarEventOccurrenceView> {
    return this.service.updateEvent(principal, eventId, body);
  }

  @Delete("events/:eventId")
  @HttpCode(204)
  @ApiOperation({ summary: "일정 삭제 또는 반복 일정 단건 제외(excludeDate)" })
  async deleteEvent(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedParam("eventId", eventIdParamSchema) eventId: string,
    @ValidatedQuery(DeleteCalendarEventQuery) query: DeleteCalendarEventQuery,
  ): Promise<void> {
    await this.service.deleteEvent(principal, eventId, query.excludeDate);
  }

  @Put("events/:eventId/rsvp")
  @HttpCode(200)
  @ApiOperation({ summary: "일정 참석 응답(RSVP) 저장" })
  updateRsvp(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedParam("eventId", eventIdParamSchema) eventId: string,
    @ValidatedBody(UpdateRsvpRequest) body: UpdateRsvpRequest,
  ): Promise<CalendarEventOccurrenceView> {
    return this.service.updateRsvp(principal, eventId, body);
  }

  @Get("export.ics")
  @ApiOperation({ summary: "RFC 5545 ICS 형식 캘린더 내보내기" })
  async exportIcs(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedQuery(ExportCalendarIcsQuery) query: ExportCalendarIcsQuery,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const ics = await this.service.exportIcs(principal, query);
    reply
      .header("Content-Type", "text/calendar; charset=utf-8")
      .header("Content-Disposition", 'attachment; filename="calendar.ics"')
      .send(ics);
  }

  @Post("import-ics")
  @HttpCode(200)
  @ApiOperation({ summary: "RFC 5545 ICS 일정 가져오기 (1MiB · 200건 상한)" })
  importIcs(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(ImportCalendarIcsRequest) body: ImportCalendarIcsRequest,
  ): Promise<ImportCalendarIcsResultView> {
    return this.service.importIcs(principal, body);
  }
}
