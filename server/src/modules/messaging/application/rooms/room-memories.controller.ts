import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import type { RoomMemorySummary } from "../../../assistant";
import { AuthGuard, CurrentPrincipal, type AuthPrincipal } from "../../../identity";
import { CreateRoomMemoryRequest } from "./room-memories.requests";
import { RoomMemoriesService } from "./room-memories.service";

@ApiTags("messaging")
@Controller("api/v1/messages/rooms/:roomId/memories")
@UseGuards(AuthGuard)
export class RoomMemoriesController {
  constructor(
    @Inject(RoomMemoriesService) private readonly roomMemoriesService: RoomMemoriesService,
  ) {}

  @Get()
  @ApiOperation({ summary: "팀 채팅방 공유 기억 목록 조회 (개인 기억과 격리)" })
  list(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
  ): Promise<RoomMemorySummary[]> {
    return this.roomMemoriesService.list(principal, roomId);
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: "팀 채팅방 공유 기억 추가" })
  create(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
    @ValidatedBody(CreateRoomMemoryRequest) body: CreateRoomMemoryRequest,
  ): Promise<RoomMemorySummary> {
    return this.roomMemoriesService.create(principal, roomId, body);
  }

  @Delete(":memoryId")
  @HttpCode(204)
  @ApiOperation({ summary: "팀 채팅방 공유 기억 삭제" })
  remove(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("roomId") roomId: string,
    @Param("memoryId") memoryId: string,
  ): Promise<void> {
    return this.roomMemoriesService.remove(principal, roomId, memoryId);
  }
}
