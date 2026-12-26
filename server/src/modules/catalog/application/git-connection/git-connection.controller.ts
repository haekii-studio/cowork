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
import { ValidatedBody, ValidatedQuery } from "../../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequirePermissions,
  type AuthPrincipal,
} from "../../../identity";
import {
  AddGitRepoRequest,
  BrowseGitReposQuery,
  CreateGitConnectionRequest,
  UpdateGitConnectionRequest,
  UpdateGitRepoRequest,
  VerifyGitConnectionRequest,
} from "./git-connection.requests";
import { GitConnectionService } from "./git-connection.service";
import type {
  BrowseGitReposView,
  CreatedGitConnectionView,
  GitConnectionRepoView,
  GitConnectionView,
  RotatedWebhookSecretView,
  SyncGitRepoResultView,
  VerifyGitConnectionResultView,
} from "./git-connection.views";

@ApiTags("git-connections")
@Controller("api/v1/admin/git")
@UseGuards(AuthGuard)
export class GitConnectionController {
  constructor(
    @Inject(GitConnectionService) private readonly service: GitConnectionService,
  ) {}

  @Get("connections")
  @RequirePermissions("settings.read")
  @ApiOperation({ summary: "연결된 다중 Git 호스팅(GitHub·GitLab·Gitea) 목록과 추적 저장소 조회" })
  listConnections(): Promise<GitConnectionView[]> {
    return this.service.listConnections();
  }

  @Post("connections/verify")
  @HttpCode(200)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "Git 호스팅 Base URL 및 토큰 실시간 검증 (SSRF·리다이렉트·404 진단)" })
  verifyConnection(
    @ValidatedBody(VerifyGitConnectionRequest) body: VerifyGitConnectionRequest,
  ): Promise<VerifyGitConnectionResultView> {
    return this.service.verifyConnection(body);
  }

  @Post("connections")
  @HttpCode(201)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "새 Git 호스팅 연결 생성 및 웹훅 시크릿 발급" })
  createConnection(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateGitConnectionRequest) body: CreateGitConnectionRequest,
  ): Promise<CreatedGitConnectionView> {
    return this.service.createConnection(principal, body);
  }

  @Patch("connections/:id")
  @HttpCode(200)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "Git 호스팅 연결 설정 수정 (Base URL 변경 시 새 토큰 필수)" })
  updateConnection(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(UpdateGitConnectionRequest) body: UpdateGitConnectionRequest,
  ): Promise<GitConnectionView> {
    return this.service.updateConnection(principal, id, body);
  }

  @Delete("connections/:id")
  @HttpCode(204)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "Git 호스팅 연결 삭제 (설치된 인앱 OAuth는 무중단 유지)" })
  removeConnection(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
  ): Promise<void> {
    return this.service.deleteConnection(principal, id);
  }

  @Post("connections/:id/rotate-webhook-secret")
  @HttpCode(200)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "Git 연결의 웹훅 시크릿 재발급" })
  rotateWebhookSecret(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
  ): Promise<RotatedWebhookSecretView> {
    return this.service.rotateWebhookSecret(principal, id);
  }

  @Get("connections/:id/remote-repos")
  @RequirePermissions("settings.read")
  @ApiOperation({ summary: "원격 Git 호스팅 저장소 목록 탐색 (Browse 피커)" })
  browseRemoteRepos(
    @Param("id") id: string,
    @ValidatedQuery(BrowseGitReposQuery) query: BrowseGitReposQuery,
  ): Promise<BrowseGitReposView> {
    return this.service.browseRemoteRepos(id, query);
  }

  @Post("connections/:id/repos")
  @HttpCode(201)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "추적 대상 Git 저장소 추가 및 즉시 자동 발견 동기화" })
  addRepo(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(AddGitRepoRequest) body: AddGitRepoRequest,
  ): Promise<GitConnectionRepoView> {
    return this.service.addRepo(principal, id, body);
  }

  @Patch("connections/:id/repos/:repoId")
  @HttpCode(200)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "추적 저장소 브랜치·활성 상태 수정" })
  updateRepo(
    @Param("id") id: string,
    @Param("repoId") repoId: string,
    @ValidatedBody(UpdateGitRepoRequest) body: UpdateGitRepoRequest,
  ): Promise<GitConnectionRepoView> {
    return this.service.updateRepo(id, repoId, body);
  }

  @Delete("connections/:id/repos/:repoId")
  @HttpCode(204)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "추적 저장소 제거" })
  removeRepo(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @Param("repoId") repoId: string,
  ): Promise<void> {
    return this.service.removeRepo(principal, id, repoId);
  }

  @Post("repos/:repoId/sync")
  @HttpCode(200)
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "추적 저장소 즉시 수동 동기화" })
  syncRepo(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("repoId") repoId: string,
  ): Promise<SyncGitRepoResultView> {
    return this.service.syncRepo(repoId, principal.userId);
  }
}
