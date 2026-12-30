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
import { BusinessException } from "../../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../../shared/error/error-code";
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequirePermissions,
  type AuthPrincipal,
} from "../../../identity";
import {
  AddGitRepoRequest,
  CreateGitConnectionRequest,
  CreatePublicSourceRequest,
  ScanGitConnectionRequest,
  UpdateGitConnectionRequest,
  UpdateGitRepoRequest,
  UpdatePublicSourceRequest,
  VerifyGitConnectionRequest,
} from "./git-connection.requests";
import type {
  BuilderSourcesOverviewView,
  CreatedGitConnectionView,
  CreatedPublicPluginSourceView,
  GitConnectionRepoView,
  GitConnectionView,
  PublicPluginSourceView,
  RotatedWebhookSecretView,
  ScanGitConnectionResultView,
  SyncGitRepoResultView,
  SyncPublicSourceResultView,
  VerifyGitConnectionResultView,
} from "./git-connection.views";
import { PluginSyncService } from "./plugin-sync.service";

@ApiTags("builder-sources")
@Controller("api/v1/builder/sources")
@UseGuards(AuthGuard)
export class BuilderSourcesController {
  constructor(
    @Inject(PluginSyncService) private readonly service: PluginSyncService,
  ) {}

  @Get()
  @ApiOperation({ summary: "Git 호스팅 연결 목록 및 공개 URL/인덱스 소스 통합 조회 (apps.publish 또는 apps.approve)" })
  list(@CurrentPrincipal() principal: AuthPrincipal): Promise<BuilderSourcesOverviewView> {
    const perms = principal.permissions ?? [];
    const allowed =
      principal.role === "owner" ||
      perms.includes("apps.publish") ||
      perms.includes("apps.approve");
    if (!allowed) {
      throw new BusinessException(
        CommonErrorCode.FORBIDDEN,
        "소스 연결 목록을 조회하려면 apps.publish 또는 apps.approve 권한이 필요합니다.",
      );
    }
    return this.service.listSources();
  }

  @Post("connections/verify")
  @HttpCode(200)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "Git 호스팅(GitHub · GitLab · Gitea) 연결 실시간 검증" })
  verifyConnection(
    @ValidatedBody(VerifyGitConnectionRequest) body: VerifyGitConnectionRequest,
  ): Promise<VerifyGitConnectionResultView> {
    return this.service.verifyConnection(body);
  }

  @Post("connections")
  @HttpCode(201)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "다중 Git 호스팅 연결 생성 및 웹훅 시크릿 발급" })
  createConnection(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateGitConnectionRequest) body: CreateGitConnectionRequest,
  ): Promise<CreatedGitConnectionView> {
    return this.service.createConnection(principal, body);
  }

  @Patch("connections/:id")
  @HttpCode(200)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "Git 호스팅 연결 수정 (Base URL 변경 시 새 토큰 필수)" })
  updateConnection(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(UpdateGitConnectionRequest) body: UpdateGitConnectionRequest,
  ): Promise<GitConnectionView> {
    return this.service.updateConnection(principal, id, body);
  }

  @Delete("connections/:id")
  @HttpCode(204)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "Git 호스팅 연결 삭제 (기존 플러그인은 무중단 경고 표시)" })
  deleteConnection(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
  ): Promise<void> {
    return this.service.deleteConnection(principal, id);
  }

  @Post("connections/:id/rotate-webhook")
  @HttpCode(200)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "Git 호스팅 연결 웹훅 시크릿 재발급" })
  rotateWebhook(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
  ): Promise<RotatedWebhookSecretView> {
    return this.service.rotateWebhookSecret(principal, id);
  }

  @Post("connections/:id/scan")
  @HttpCode(200)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "표준 규격 파일 보유 저장소 후보 스캔" })
  scanConnection(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(ScanGitConnectionRequest) body: ScanGitConnectionRequest,
  ): Promise<ScanGitConnectionResultView> {
    return this.service.scanConnectionCandidates(principal, id, body.maxRepos);
  }

  @Post("connections/:id/repos")
  @HttpCode(201)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "저장소 추가 또는 후보 저장소 활성화" })
  addRepo(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @ValidatedBody(AddGitRepoRequest) body: AddGitRepoRequest,
  ): Promise<GitConnectionRepoView> {
    return this.service.addOrActivateRepo(principal, id, body);
  }

  @Patch("connections/:id/repos/:repoId")
  @HttpCode(200)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "저장소 설정 변경 및 활성화/비활성화 (활성화 시 즉시 동기화)" })
  updateRepo(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @Param("repoId") repoId: string,
    @ValidatedBody(UpdateGitRepoRequest) body: UpdateGitRepoRequest,
  ): Promise<GitConnectionRepoView> {
    return this.service.updateRepo(principal, id, repoId, body);
  }

  @Delete("connections/:id/repos/:repoId")
  @HttpCode(204)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "연결된 저장소 제거 (기존 설치·OAuth는 경고 상태로 보존)" })
  deleteRepo(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @Param("repoId") repoId: string,
  ): Promise<void> {
    return this.service.deleteRepo(principal, id, repoId);
  }

  @Post("connections/:id/repos/:repoId/sync")
  @HttpCode(200)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "연결된 저장소 즉시 동기화 실행" })
  syncRepo(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("id") id: string,
    @Param("repoId") repoId: string,
  ): Promise<SyncGitRepoResultView> {
    return this.service.syncRepository(id, repoId, principal.userId);
  }

  @Post("public")
  @HttpCode(201)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "무토큰 공개 Git URL 1줄 연결 또는 공개 인덱스 레포 구독" })
  createPublic(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreatePublicSourceRequest) body: CreatePublicSourceRequest,
  ): Promise<CreatedPublicPluginSourceView> {
    return this.service.createPublicSource(principal, body);
  }

  @Patch("public/:slug")
  @HttpCode(200)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "공개 URL/인덱스 소스 설정 수정" })
  updatePublic(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
    @ValidatedBody(UpdatePublicSourceRequest) body: UpdatePublicSourceRequest,
  ): Promise<PublicPluginSourceView> {
    return this.service.updatePublicSource(principal, slug, body);
  }

  @Post("public/:slug/sync")
  @HttpCode(200)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "공개 URL/인덱스 소스 즉시 동기화 실행" })
  syncPublic(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
  ): Promise<SyncPublicSourceResultView> {
    return this.service.syncPublicSource(slug, principal.userId);
  }

  @Delete("public/:slug")
  @HttpCode(204)
  @RequirePermissions("apps.approve")
  @ApiOperation({ summary: "공개 URL/인덱스 소스 제거" })
  deletePublic(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("slug") slug: string,
  ): Promise<void> {
    return this.service.deletePublicSource(principal, slug);
  }
}
