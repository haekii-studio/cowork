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
import type { AuthPrincipal } from "../../identity.facade";
import type { ProjectSnippetsView, ProjectView } from "../identity.views";
import { CurrentPrincipal, RequirePermissions, RequireScope } from "../auth.decorators";
import { AuthGuard } from "../session.guard";
import { CreateProjectRequest, UpdateProjectRequest } from "./project.requests";
import { ProjectService } from "./project.service";

@ApiTags("projects")
@Controller("api/v1/projects")
@UseGuards(AuthGuard)
export class ProjectController {
  constructor(@Inject(ProjectService) private readonly projectService: ProjectService) {}

  @Get()
  @ApiOperation({ summary: "등록된 프로젝트 화이트리스트 목록 조회" })
  list(@CurrentPrincipal() principal: AuthPrincipal): Promise<ProjectView[]> {
    return this.projectService.listProjects(principal);
  }

  @Get(":slug")
  @ApiOperation({ summary: "프로젝트 단건 상세 조회" })
  getOne(@Param("slug") slug: string): Promise<ProjectView> {
    return this.projectService.getProjectBySlug(slug);
  }

  @Get(":slug/snippets")
  @ApiOperation({ summary: "로컬 .mcp.json 및 2중 격리용 .cowork-project.json 스니펫 생성" })
  getSnippets(@Param("slug") slug: string): Promise<ProjectSnippetsView> {
    return this.projectService.getSnippets(slug);
  }

  @Post()
  @HttpCode(201)
  @RequirePermissions("settings.manage")
  @RequireScope("projects:write")
  @ApiOperation({ summary: "프로젝트 화이트리스트 등록" })
  create(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateProjectRequest) body: CreateProjectRequest,
  ): Promise<ProjectView> {
    return this.projectService.createProject(principal, body);
  }

  @Patch(":slug")
  @HttpCode(200)
  @RequirePermissions("settings.manage")
  @RequireScope("projects:write")
  @ApiOperation({ summary: "프로젝트 정보 수정" })
  update(
    @Param("slug") slug: string,
    @ValidatedBody(UpdateProjectRequest) body: UpdateProjectRequest,
  ): Promise<ProjectView> {
    return this.projectService.updateProject(slug, body);
  }

  @Post(":slug/rotate-marker")
  @HttpCode(200)
  @RequirePermissions("settings.manage")
  @RequireScope("projects:write")
  @ApiOperation({ summary: "프로젝트 루트 마커 토큰 회전" })
  rotateMarker(@Param("slug") slug: string): Promise<ProjectView> {
    return this.projectService.rotateMarkerToken(slug);
  }

  @Delete(":slug")
  @HttpCode(204)
  @RequirePermissions("settings.manage")
  @RequireScope("projects:write")
  @ApiOperation({ summary: "프로젝트 소프트 삭제" })
  async remove(@Param("slug") slug: string): Promise<void> {
    await this.projectService.deleteProject(slug);
  }
}
