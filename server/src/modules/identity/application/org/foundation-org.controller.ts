import { Controller, Get, Inject, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { RequireOAuthScopes } from "../auth.decorators";
import type {
  FoundationOrgMemberView,
  FoundationOrgSnapshotView,
  FoundationOrgTeamView,
} from "../identity.views";
import { OAuthScopeGuard } from "../oauth-scope.guard";
import { TeamService } from "../team/team.service";

/**
 * 외부 인앱(호호코워크 등)에 조직 멤버·팀 트리·대표 소속 팀을 제공하는 파운데이션 API입니다.
 */
@ApiTags("foundation-org")
@Controller("api/v1/foundation/org")
@UseGuards(OAuthScopeGuard)
@RequireOAuthScopes("org:read")
export class FoundationOrgController {
  constructor(@Inject(TeamService) private readonly teamService: TeamService) {}

  @Get()
  @ApiOperation({ summary: "조직 멤버 및 팀 트리 통합 스냅샷 조회 (Bearer org:read)" })
  getSnapshot(): Promise<FoundationOrgSnapshotView> {
    return this.teamService.getFoundationOrgSnapshot();
  }

  @Get("members")
  @ApiOperation({ summary: "조직 멤버 목록 조회 (id, name, email, title, status, primaryTeamId)" })
  async listMembers(): Promise<{ items: FoundationOrgMemberView[] }> {
    const snapshot = await this.teamService.getFoundationOrgSnapshot();
    return { items: snapshot.members };
  }

  @Get("teams")
  @ApiOperation({ summary: "조직 팀 트리 조회 (0개이면 teamsEnabled=false)" })
  async listTeams(): Promise<{ teamsEnabled: boolean; items: FoundationOrgTeamView[] }> {
    const snapshot = await this.teamService.getFoundationOrgSnapshot();
    return { teamsEnabled: snapshot.teamsEnabled, items: snapshot.teams };
  }
}
