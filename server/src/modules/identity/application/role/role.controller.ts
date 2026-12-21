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
import type {
  PermissionDefinition,
  PermissionGroupMeta,
} from "../../domain/role/permission-key";
import type { AuthPrincipal } from "../../identity.facade";
import { CurrentPrincipal, RequirePermissions } from "../auth.decorators";
import type { RoleView } from "../identity.views";
import { AuthGuard } from "../session.guard";
import { CreateRoleRequest, ReplaceRoleMembersRequest, UpdateRoleRequest } from "./role.requests";
import { RoleService } from "./role.service";

@ApiTags("roles")
@Controller("api/v1")
@UseGuards(AuthGuard)
export class RoleController {
  constructor(@Inject(RoleService) private readonly roleService: RoleService) {}

  @Get("roles")
  @ApiOperation({ summary: "활성 역할 목록 및 권한 스위치 조회" })
  listRoles(): Promise<RoleView[]> {
    return this.roleService.listRoles();
  }

  @Get("roles/permissions")
  @ApiOperation({ summary: "기능 스위치 16종 카탈로그(4개 그룹) 조회" })
  listPermissions(): {
    groups: readonly PermissionGroupMeta[];
    permissions: readonly PermissionDefinition[];
  } {
    return this.roleService.getPermissionCatalog();
  }

  @Post("admin/roles")
  @HttpCode(201)
  @RequirePermissions("org.members")
  @ApiOperation({ summary: "새 역할 생성 (org.members 권한)" })
  createRole(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateRoleRequest) body: CreateRoleRequest,
  ): Promise<RoleView> {
    return this.roleService.createRole(body, principal);
  }

  @Patch("admin/roles/:id")
  @RequirePermissions("org.members")
  @ApiOperation({ summary: "역할 이름·설명·권한 스위치 수정 (org.members 권한)" })
  updateRole(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(UpdateRoleRequest) body: UpdateRoleRequest,
  ): Promise<RoleView> {
    return this.roleService.updateRole(id, body, principal);
  }

  @Put("admin/roles/:id/members")
  @RequirePermissions("org.members")
  @ApiOperation({ summary: "역할 보유 멤버 일괄 갱신 (org.members 권한)" })
  replaceMembers(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(ReplaceRoleMembersRequest) body: ReplaceRoleMembersRequest,
  ): Promise<RoleView> {
    return this.roleService.replaceMembers(id, body.userIds, principal);
  }

  @Delete("admin/roles/:id")
  @HttpCode(204)
  @RequirePermissions("org.members")
  @ApiOperation({ summary: "커스텀 역할 삭제 (시스템 역할 보호 · org.members 권한)" })
  deleteRole(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
  ): Promise<void> {
    return this.roleService.deleteRole(id, principal);
  }
}
