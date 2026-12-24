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
import { CurrentPrincipal, RequirePermissions } from "../auth.decorators";
import type { TeamsListView, TeamView } from "../identity.views";
import { AuthGuard } from "../session.guard";
import { CreateTeamRequest, ReplaceTeamMembersRequest, UpdateTeamRequest } from "./team.requests";
import { TeamService } from "./team.service";

@ApiTags("teams")
@Controller("api/v1")
@UseGuards(AuthGuard)
export class TeamController {
  constructor(@Inject(TeamService) private readonly teamService: TeamService) {}

  @Get("teams")
  @ApiOperation({ summary: "선택적 팀 계층 트리 조회 (0개이면 teamsEnabled=false)" })
  listTeams(): Promise<TeamsListView> {
    return this.teamService.listTeams();
  }

  @Post("admin/teams")
  @HttpCode(201)
  @RequirePermissions("directory.manage")
  @ApiOperation({ summary: "새 팀 생성 (org.members 권한)" })
  createTeam(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateTeamRequest) body: CreateTeamRequest,
  ): Promise<TeamView> {
    return this.teamService.createTeam(body, principal);
  }

  @Patch("admin/teams/:id")
  @RequirePermissions("directory.manage")
  @ApiOperation({ summary: "팀 이름·설명·상위 팀·리더 수정 (순환 차단 · org.members 권한)" })
  updateTeam(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(UpdateTeamRequest) body: UpdateTeamRequest,
  ): Promise<TeamView> {
    return this.teamService.updateTeam(id, body, principal);
  }

  @Put("admin/teams/:id/members")
  @RequirePermissions("directory.manage")
  @ApiOperation({ summary: "팀 구성원 및 주 소속(isPrimary) 갱신 (org.members 권한)" })
  replaceMembers(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(ReplaceTeamMembersRequest) body: ReplaceTeamMembersRequest,
  ): Promise<TeamView> {
    return this.teamService.replaceMembers(id, body.members, principal);
  }

  @Delete("admin/teams/:id")
  @HttpCode(204)
  @RequirePermissions("directory.manage")
  @ApiOperation({ summary: "팀 삭제 (하위 팀은 상위 팀으로 승격 · org.members 권한)" })
  deleteTeam(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
  ): Promise<void> {
    return this.teamService.deleteTeam(id, principal);
  }
}
