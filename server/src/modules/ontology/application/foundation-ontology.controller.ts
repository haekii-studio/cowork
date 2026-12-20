import { Controller, Get, Inject, Param, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { CursorSlice } from "../../../shared/persistence/cursor";
import { ValidatedQuery } from "../../../shared/web/zod-validation";
import { OAuthScopeGuard, RequireOAuthScopes } from "../../identity";
import type { OntologyEntityDetail, OntologyEntitySummary } from "../ontology.facade";
import { SearchOntologyQuery } from "./ontology.requests";
import { OntologyService } from "./ontology.service";

@ApiTags("foundation-ontology")
@Controller("api/v1/foundation/ontology")
@UseGuards(OAuthScopeGuard)
@RequireOAuthScopes("ontology:read")
export class FoundationOntologyController {
  constructor(@Inject(OntologyService) private readonly service: OntologyService) {}

  @Get("entities")
  @ApiOperation({ summary: "인앱용 레이어 1 온톨로지 엔티티 목록·검색 (Bearer ontology:read)" })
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
  @ApiOperation({ summary: "인앱용 레이어 1 온톨로지 단건 상세 조회 (Bearer ontology:read)" })
  getOne(@Param("entityKey") entityKey: string): Promise<OntologyEntityDetail> {
    return this.service.getDetailByKey(entityKey);
  }
}
