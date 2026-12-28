import { Controller, Delete, HttpCode, Inject, Put, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody, ValidatedParam } from "../../../shared/web/zod-validation";
import {
  CurrentOAuthContext,
  OAuthScopeGuard,
  RequireOAuthScopes,
  type OAuthAccessContext,
} from "../../identity";
import {
  externalEventIdParamSchema,
  UpsertFoundationCalendarEventRequest,
} from "./calendar.requests";
import { CalendarService } from "./calendar.service";
import type { FoundationCalendarEventView } from "./calendar.views";

@ApiTags("foundation-calendar")
@Controller("api/v1/foundation/calendar")
@UseGuards(OAuthScopeGuard)
export class FoundationCalendarController {
  constructor(@Inject(CalendarService) private readonly service: CalendarService) {}

  @Put("events/:externalId")
  @HttpCode(200)
  @RequireOAuthScopes("calendar:write")
  @ApiOperation({ summary: "플러그인 소유 읽기 전용 외부 일정 멱등 등록·수정 (Bearer calendar:write)" })
  upsertEvent(
    @CurrentOAuthContext() oauth: OAuthAccessContext,
    @ValidatedParam("externalId", externalEventIdParamSchema) externalId: string,
    @ValidatedBody(UpsertFoundationCalendarEventRequest)
    body: UpsertFoundationCalendarEventRequest,
  ): Promise<FoundationCalendarEventView> {
    return this.service.upsertFromFoundation(oauth, externalId, body);
  }

  @Delete("events/:externalId")
  @HttpCode(204)
  @RequireOAuthScopes("calendar:write")
  @ApiOperation({ summary: "플러그인 소유 외부 일정 삭제 (Bearer calendar:write)" })
  async deleteEvent(
    @CurrentOAuthContext() oauth: OAuthAccessContext,
    @ValidatedParam("externalId", externalEventIdParamSchema) externalId: string,
  ): Promise<void> {
    await this.service.deleteFromFoundation(oauth, externalId);
  }
}
