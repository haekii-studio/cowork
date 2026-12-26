import { Controller, Get, Inject } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { getEnv } from "../../../../shared/config/env";
import type { WellKnownSkillsIndexView } from "../catalog.views";
import { CatalogItemService } from "./catalog-item.service";

/**
 * 레이어 3 보조 출구: 공개(public) · 승인(verified) 스킬만 노출하는 표준 Agent Skills 디스커버리 피드입니다.
 */
@ApiTags("well-known")
@Controller(".well-known/agent-skills")
export class WellKnownSkillsController {
  constructor(@Inject(CatalogItemService) private readonly itemService: CatalogItemService) {}

  @Get("index.json")
  @ApiOperation({ summary: "공개 승인 스킬 표준 인덱스 (/.well-known/agent-skills/index.json)" })
  async getIndex(): Promise<WellKnownSkillsIndexView> {
    const publicUrl = getEnv().COWORK_PUBLIC_URL.replace(/\/+$/, "");
    const skills = await this.itemService.listPublicVerifiedSkills();
    return {
      schemaVersion: "0.2.0",
      skills: skills.map((s) => ({
        name: s.slug,
        description: s.description,
        version: s.version,
        url: `${publicUrl}/api/v1/catalog/items/skill/${s.slug}`,
      })),
    };
  }
}
