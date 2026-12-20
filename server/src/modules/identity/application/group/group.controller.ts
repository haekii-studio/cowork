import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import type { AuthPrincipal } from "../../identity.facade";
import { CurrentPrincipal, RequireRoles } from "../auth.decorators";
import type { GroupView } from "../identity.views";
import { AuthGuard } from "../session.guard";
import {
  CreateGroupRequest,
  ReplaceGroupMembersRequest,
  UpdateGroupRequest,
} from "./group.requests";
import { GroupService } from "./group.service";

@ApiTags("groups")
@Controller("api/v1")
@UseGuards(AuthGuard)
export class GroupController {
  constructor(@Inject(GroupService) private readonly groupService: GroupService) {}

  @Get("groups")
  @ApiOperation({ summary: "평면 권한·알림 그룹 목록 조회" })
  listGroups(): Promise<GroupView[]> {
    return this.groupService.listGroups();
  }

  @Post("admin/groups")
  @HttpCode(201)
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "평면 그룹 생성 (관리자 전용)" })
  createGroup(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateGroupRequest) body: CreateGroupRequest,
  ): Promise<GroupView> {
    return this.groupService.createGroup(body, principal);
  }

  @Patch("admin/groups/:id")
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "평면 그룹 수정 (관리자 전용)" })
  updateGroup(
    @Param("id") id: string,
    @ValidatedBody(UpdateGroupRequest) body: UpdateGroupRequest,
  ): Promise<GroupView> {
    return this.groupService.updateGroup(id, body);
  }

  @Put("admin/groups/:id/members")
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "그룹 구성원 일괄 갱신 (관리자 전용)" })
  replaceMembers(
    @Param("id") id: string,
    @ValidatedBody(ReplaceGroupMembersRequest) body: ReplaceGroupMembersRequest,
  ): Promise<GroupView> {
    return this.groupService.replaceMembers(id, body.userIds);
  }

  @Delete("admin/groups/:id")
  @HttpCode(204)
  @RequireRoles("owner", "admin")
  @ApiOperation({ summary: "평면 그룹 삭제 (관리자 전용)" })
  deleteGroup(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
  ): Promise<void> {
    return this.groupService.deleteGroup(id, principal);
  }
}
