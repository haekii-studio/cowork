import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { BusinessException } from "../../../shared/error/business-exception";
import { CommonErrorCode } from "../../../shared/error/error-code";
import type { CursorSlice } from "../../../shared/persistence/cursor";
import { ValidatedBody, ValidatedQuery } from "../../../shared/web/zod-validation";
import {
  AuthGuard,
  CurrentPrincipal,
  RequirePermissions,
  RequireScope,
  type AuthPrincipal,
} from "../../identity";
import type {
  ImpactReport,
  OntologyEntityDetail,
  OntologyEntitySummary,
} from "../ontology.facade";
import {
  CreateOntologyRequest,
  ImportYamlRequest,
  RollbackOntologyRequest,
  SearchOntologyQuery,
  UpdateOntologyRequest,
} from "./ontology.requests";
import { OntologyService } from "./ontology.service";
import type { OntologyStatsView, RevisionView, YamlImportView } from "./ontology.views";

@ApiTags("ontology")
@Controller("api/v1/ontology")
@UseGuards(AuthGuard)
export class OntologyController {
  constructor(@Inject(OntologyService) private readonly service: OntologyService) {}

  @Get("stats")
  @RequireScope("ontology:read")
  @ApiOperation({ summary: "레이어 1 온톨로지 통계 (네임스페이스·상태별 건수)" })
  stats(): Promise<OntologyStatsView> {
    return this.service.getStats();
  }

  @Get("entities")
  @RequireScope("ontology:read")
  @ApiOperation({ summary: "레이어 1 온톨로지 엔티티 커서 기반 목록·검색" })
  list(
    @ValidatedQuery(SearchOntologyQuery) query: SearchOntologyQuery,
  ): Promise<CursorSlice<OntologyEntitySummary>> {
    return this.service.search({
      q: query.q || undefined,
      namespace: query.namespace,
      domainGroup: query.domainGroup,
      status: query.status,
      cursor: query.cursor || undefined,
      size: query.size,
    });
  }

  @Get("entities/:entityKey")
  @RequireScope("ontology:read")
  @ApiOperation({ summary: "레이어 1 엔티티 단건 상세 및 직접 관계 조회" })
  getOne(@Param("entityKey") entityKey: string): Promise<OntologyEntityDetail> {
    return this.service.getDetailByKey(entityKey);
  }

  @Post("entities")
  @HttpCode(201)
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "레이어 1 엔티티 생성 (일반 팀원은 needs-review 초안만 허용)" })
  create(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateOntologyRequest) body: CreateOntologyRequest,
  ): Promise<OntologyEntityDetail> {
    const canWriteVerified =
      principal.role === "owner" || (principal.permissions ?? []).includes("knowledge.write");
    if (!canWriteVerified) {
      if (body.status === "verified") {
        throw new BusinessException(
          CommonErrorCode.FORBIDDEN,
          "레이어 1 verified 상태 지정은 knowledge.write 권한이 필요합니다.",
        );
      }
      return this.service.createEntity({ ...body, status: "needs-review" }, principal.userId);
    }
    return this.service.createEntity(body, principal.userId);
  }

  @Patch("entities/:entityKey")
  @HttpCode(200)
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "레이어 1 엔티티 수정 및 리비전 기록 (일반 팀원은 needs-review 전환)" })
  update(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("entityKey") entityKey: string,
    @ValidatedBody(UpdateOntologyRequest) body: UpdateOntologyRequest,
  ): Promise<OntologyEntityDetail> {
    const canWriteVerified =
      principal.role === "owner" || (principal.permissions ?? []).includes("knowledge.write");
    if (!canWriteVerified) {
      if (body.status === "verified") {
        throw new BusinessException(
          CommonErrorCode.FORBIDDEN,
          "레이어 1 verified 승인은 knowledge.write 권한이 필요합니다.",
        );
      }
      return this.service.updateEntity(
        entityKey,
        { ...body, status: "needs-review" },
        principal.userId,
      );
    }
    return this.service.updateEntity(entityKey, body, principal.userId);
  }

  @Post("entities/:entityKey/approve")
  @HttpCode(200)
  @RequirePermissions("knowledge.write")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "레이어 1 엔티티 verified 승인 전환" })
  approve(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("entityKey") entityKey: string,
  ): Promise<OntologyEntityDetail> {
    return this.service.approveEntity(entityKey, principal.userId);
  }

  @Get("entities/:entityKey/revisions")
  @RequireScope("ontology:read")
  @ApiOperation({ summary: "레이어 1 엔티티 변경 리비전 이력 조회" })
  revisions(@Param("entityKey") entityKey: string): Promise<RevisionView[]> {
    return this.service.listRevisions(entityKey);
  }

  @Post("entities/:entityKey/rollback")
  @HttpCode(200)
  @RequirePermissions("knowledge.write")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "특정 리비전 상태로 롤백" })
  rollback(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("entityKey") entityKey: string,
    @ValidatedBody(RollbackOntologyRequest) body: RollbackOntologyRequest,
  ): Promise<OntologyEntityDetail> {
    return this.service.rollbackEntity(entityKey, body, principal.userId);
  }

  @Get("entities/:entityKey/impact")
  @RequireScope("ontology:read")
  @ApiOperation({ summary: "WITH RECURSIVE 기반 레이어 1·2 영향도 분석" })
  impact(
    @Param("entityKey") entityKey: string,
    @Query("maxDepth") maxDepthRaw?: string,
  ): Promise<ImpactReport> {
    const maxDepth = maxDepthRaw ? Number.parseInt(maxDepthRaw, 10) : 5;
    return this.service.analyzeImpact(entityKey, Number.isFinite(maxDepth) ? maxDepth : 5);
  }

  @Delete("entities/:entityKey")
  @HttpCode(204)
  @RequirePermissions("knowledge.write")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "레이어 1 엔티티 소프트 삭제" })
  async remove(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("entityKey") entityKey: string,
  ): Promise<void> {
    await this.service.deleteEntity(entityKey, principal.userId);
  }

  @Post("import/yaml")
  @HttpCode(200)
  @RequirePermissions("knowledge.write")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "구 hq map/*.yaml 포맷 시드 일괄 임포트" })
  importYaml(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(ImportYamlRequest) body: ImportYamlRequest,
  ): Promise<YamlImportView> {
    return this.service.importSeedYaml(body.files, principal.userId);
  }
}
