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
import { AuthGuard, RequirePermissions, RequireScope } from "../../../identity";
import type {
  KnowledgeConstraintView,
  KnowledgeEntityTypeView,
  KnowledgeRelationTypeView,
  KnowledgeSchemaView,
} from "../../ontology.facade";
import {
  CreateConstraintRequest,
  CreateEntityTypeRequest,
  CreateRelationTypeRequest,
  UpdateConstraintRequest,
  UpdateEntityTypeRequest,
} from "./kb-schema.requests";
import { KbSchemaService } from "./kb-schema.service";

@ApiTags("ontology")
@Controller("api/v1/ontology/schema")
@UseGuards(AuthGuard)
export class KbSchemaController {
  constructor(@Inject(KbSchemaService) private readonly service: KbSchemaService) {}

  @Get()
  @RequirePermissions("knowledge.read")
  @RequireScope("ontology:read")
  @ApiOperation({ summary: "지식베이스 TBox 유형·관계·규칙 사전 조회" })
  getSchema(): Promise<KnowledgeSchemaView> {
    return this.service.getSchema();
  }

  @Post("entity-types")
  @HttpCode(201)
  @RequirePermissions("knowledge.write")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "지식 유형(TBox) 추가" })
  createEntityType(
    @ValidatedBody(CreateEntityTypeRequest) body: CreateEntityTypeRequest,
  ): Promise<KnowledgeEntityTypeView> {
    return this.service.createEntityType(body);
  }

  @Patch("entity-types/:slug")
  @HttpCode(200)
  @RequirePermissions("knowledge.write")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "지식 유형(TBox) 수정" })
  updateEntityType(
    @Param("slug") slug: string,
    @ValidatedBody(UpdateEntityTypeRequest) body: UpdateEntityTypeRequest,
  ): Promise<KnowledgeEntityTypeView> {
    return this.service.updateEntityType(slug, body);
  }

  @Delete("entity-types/:slug")
  @HttpCode(204)
  @RequirePermissions("knowledge.write")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "비코어 지식 유형(TBox) 삭제" })
  async deleteEntityType(@Param("slug") slug: string): Promise<void> {
    await this.service.deleteEntityType(slug);
  }

  @Post("relation-types")
  @HttpCode(201)
  @RequirePermissions("knowledge.write")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "1급 의미 관계 유형 추가" })
  createRelationType(
    @ValidatedBody(CreateRelationTypeRequest) body: CreateRelationTypeRequest,
  ): Promise<KnowledgeRelationTypeView> {
    return this.service.createRelationType(body);
  }

  @Delete("relation-types/:key")
  @HttpCode(204)
  @RequirePermissions("knowledge.write")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "비코어 관계 유형 삭제" })
  async deleteRelationType(@Param("key") key: string): Promise<void> {
    await this.service.deleteRelationType(key);
  }

  @Post("constraints")
  @HttpCode(201)
  @RequirePermissions("knowledge.write")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "지식베이스 점검 규칙 추가" })
  createConstraint(
    @ValidatedBody(CreateConstraintRequest) body: CreateConstraintRequest,
  ): Promise<KnowledgeConstraintView> {
    return this.service.createConstraint(body);
  }

  @Patch("constraints/:id")
  @HttpCode(200)
  @RequirePermissions("knowledge.write")
  @RequireScope("ontology:write")
  @ApiOperation({ summary: "점검 규칙 수정·활성 토글 (잠금 코어 규칙은 비활성화 불가)" })
  updateConstraint(
    @Param("id") id: string,
    @ValidatedBody(UpdateConstraintRequest) body: UpdateConstraintRequest,
  ): Promise<KnowledgeConstraintView> {
    return this.service.updateConstraint(id, body);
  }
}
