import { Controller, Delete, Get, HttpCode, Inject, Param, Post, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { AuthGuard, CurrentPrincipal, type AuthPrincipal } from "../../../identity";
import type { ChatMessageBookmarkView } from "../messaging.views";
import { BookmarksService } from "./bookmarks.service";

@ApiTags("messaging")
@Controller("api/v1/messages/bookmarks")
@UseGuards(AuthGuard)
export class BookmarksController {
  constructor(@Inject(BookmarksService) private readonly service: BookmarksService) {}

  @Get()
  @ApiOperation({ summary: "내 메시지 북마크 목록 조회 (활성 참여 방만 포함)" })
  listBookmarks(@CurrentPrincipal() principal: AuthPrincipal): Promise<ChatMessageBookmarkView[]> {
    return this.service.listBookmarks(principal);
  }

  @Post(":messageId")
  @HttpCode(200)
  @ApiOperation({ summary: "메시지 북마크 저장" })
  addBookmark(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("messageId") messageId: string,
  ): Promise<ChatMessageBookmarkView> {
    return this.service.addBookmark(principal, messageId);
  }

  @Delete(":messageId")
  @HttpCode(204)
  @ApiOperation({ summary: "메시지 북마크 해제" })
  removeBookmark(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("messageId") messageId: string,
  ): Promise<void> {
    return this.service.removeBookmark(principal, messageId);
  }
}
