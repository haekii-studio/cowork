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
import { ValidatedBody, ValidatedQuery } from "../../../../shared/web/zod-validation";
import type {
  PermissionDefinition,
  PermissionDomainMeta,
  PermissionGroupMeta,
} from "../../domain/role/permission-key";
import type { AuthPrincipal } from "../../identity.facade";
import { CurrentPrincipal, RequirePermissions } from "../auth.decorators";
import type { RoleView, TransferOwnershipResultView } from "../identity.views";
import { AuthGuard } from "../session.guard";
import {
  CreateRoleRequest,
  DeleteRoleQuery,
  ReplaceRoleMembersRequest,
  TransferOwnershipRequest,
  UpdateRoleRequest,
} from "./role.requests";
import { RoleService } from "./role.service";

@ApiTags("roles")
@Controller("api/v1")
@UseGuards(AuthGuard)
export class RoleController {
  constructor(@Inject(RoleService) private readonly roleService: RoleService) {}

  @Get("roles")
  @ApiOperation({ summary: "활성 역할 목록 및 7도메인 권한 조회" })
  listRoles(): Promise<RoleView[]> {
    return this.roleService.listRoles();
  }

  @Get("roles/permissions")
  @ApiOperation({ summary: "7도메인 단계형 권한 카탈로그(15키) 조회" })
  listPermissions(): {
    domains: readonly PermissionDomainMeta[];
    groups: readonly PermissionGroupMeta[];
    permissions: readonly PermissionDefinition[];
  } {
    return this.roleService.getPermissionCatalog();
  }

  @Post("admin/roles")
  @HttpCode(201)
  @RequirePermissions("roles.manage")
  @ApiOperation({ summary: "새 역할 생성 (roles.manage 권한)" })
  createRole(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateRoleRequest) body: CreateRoleRequest,
  ): Promise<RoleView> {
    return this.roleService.createRole(body, principal);
  }

  @Patch("admin/roles/:id")
  @RequirePermissions("roles.manage")
  @ApiOperation({ summary: "역할 이름·설명·권한 수준 수정 (roles.manage 권한)" })
  updateRole(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(UpdateRoleRequest) body: UpdateRoleRequest,
  ): Promise<RoleView> {
    return this.roleService.updateRole(id, body, principal);
  }

  @Put("admin/roles/:id/members")
  @RequirePermissions("roles.manage")
  @ApiOperation({ summary: "역할 배정 멤버 일괄 갱신 (1인 1역할 · 해제 시 멤버 전환)" })
  replaceMembers(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(ReplaceRoleMembersRequest) body: ReplaceRoleMembersRequest,
  ): Promise<RoleView> {
    return this.roleService.replaceMembers(id, body.userIds, principal);
  }

  @Post("admin/roles/owner/transfer")
  @HttpCode(200)
  @RequirePermissions("roles.manage")
  @ApiOperation({ summary: "소유자 권한 안전 이전 (원자적 교체 · 소유자 전용)" })
  transferOwnership(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(TransferOwnershipRequest) body: TransferOwnershipRequest,
  ): Promise<TransferOwnershipResultView> {
    return this.roleService.transferOwnership(body, principal);
  }

  @Delete("admin/roles/:id")
  @HttpCode(204)
  @RequirePermissions("roles.manage")
  @ApiOperation({ summary: "커스텀 역할 삭제 및 배정 멤버 대체 역할 전환 (roles.manage 권한)" })
  deleteRole(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedQuery(DeleteRoleQuery) query: DeleteRoleQuery,
  ): Promise<void> {
    return this.roleService.deleteRole(id, principal, query.fallbackRoleId);
  }
}
