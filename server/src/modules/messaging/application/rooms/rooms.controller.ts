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
import {
  AddRoomMembersRequest,
  CreateRoomRequest,
  MarkRoomReadRequest,
  UpdateRoomRequest,
} from "../messaging.requests";
import type {
  ChatMessageView,
  ChatRoomDetailView,
  ChatRoomSummaryView,
  MessagingDirectoryView,
} from "../messaging.views";
import { RoomsService } from "./rooms.service";

@ApiTags("messaging")
@Controller("api/v1/messages")
@UseGuards(AuthGuard)
export class RoomsController {
  constructor(@Inject(RoomsService) private readonly roomsService: RoomsService) {}

  @Get("directory")
  @ApiOperation({ summary: "대화 가능한 활성 팀원 및 접근 가능 에이전트 목록 조회" })
  getDirectory(@CurrentPrincipal() principal: AuthPrincipal): Promise<MessagingDirectoryView> {
    return this.roomsService.getDirectory(principal);
  }

  @Get("rooms")
  @ApiOperation({ summary: "내 대화방 목록 조회 (기본 에이전트 상시 방 자동 보장)" })
  listRooms(@CurrentPrincipal() principal: AuthPrincipal): Promise<ChatRoomSummaryView[]> {
    return this.roomsService.listRooms(principal);
  }

  @Post("rooms")
  @HttpCode(201)
  @ApiOperation({ summary: "1:1 DM · 에이전트 DM 열기(재사용) 또는 그룹 대화방 생성" })
  createOrOpenRoom(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateRoomRequest) body: CreateRoomRequest,
  ): Promise<ChatRoomDetailView> {
    return this.roomsService.createOrOpenRoom(principal, body);
  }

  @Get("rooms/:roomId")
  @ApiOperation({ summary: "대화방 상세 정보·참여자·대기 승인·일정 건수 조회" })
  getRoomDetail(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
  ): Promise<ChatRoomDetailView> {
    return this.roomsService.getRoomDetail(principal, roomId);
  }

  @Patch("rooms/:roomId")
  @ApiOperation({ summary: "대화방 이름·설명 변경 및 내 고정/음소거 설정" })
  updateRoom(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
    @ValidatedBody(UpdateRoomRequest) body: UpdateRoomRequest,
  ): Promise<ChatRoomDetailView> {
    return this.roomsService.updateRoom(principal, roomId, body);
  }

  @Delete("rooms/:roomId")
  @HttpCode(204)
  @ApiOperation({ summary: "에이전트 1:1 대화방 완전 삭제" })
  deleteRoom(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
  ): Promise<void> {
    return this.roomsService.deleteRoom(principal, roomId);
  }

  @Post("rooms/:roomId/members")
  @HttpCode(200)
  @ApiOperation({ summary: "그룹 대화방에 멤버 또는 에이전트 초대" })
  addMembers(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
    @ValidatedBody(AddRoomMembersRequest) body: AddRoomMembersRequest,
  ): Promise<ChatRoomDetailView> {
    return this.roomsService.addMembers(principal, roomId, body);
  }

  @Delete("rooms/:roomId/members/:memberId")
  @HttpCode(204)
  @ApiOperation({ summary: "그룹 대화방 참여자 제외 또는 방 나가기" })
  removeMember(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
    @Param("memberId") memberId: string,
  ): Promise<void> {
    return this.roomsService.removeMember(principal, roomId, memberId);
  }

  @Patch("rooms/:roomId/read")
  @HttpCode(200)
  @ApiOperation({ summary: "대화방 읽음 커서(lastReadSeq) 갱신" })
  markRead(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
    @ValidatedBody(MarkRoomReadRequest) body: MarkRoomReadRequest,
  ): Promise<{ roomId: string; lastReadSeq: number }> {
    return this.roomsService.markRead(principal, roomId, body);
  }

  @Post("rooms/:roomId/reset-context")
  @HttpCode(201)
  @ApiOperation({ summary: "에이전트 대화 문맥 초기화 구분선 삽입" })
  resetContext(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
  ): Promise<ChatMessageView> {
    return this.roomsService.resetContext(principal, roomId);
  }
}
