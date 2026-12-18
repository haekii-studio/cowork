import { Controller, Get, Inject, Res } from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import type { FastifyReply } from "fastify";
import { BrandingService } from "./branding.service";

@ApiExcludeController()
@Controller()
export class ManifestController {
  constructor(@Inject(BrandingService) private readonly service: BrandingService) {}

  @Get("manifest.webmanifest")
  async getManifest(@Res() reply: FastifyReply): Promise<void> {
    const manifest = await this.service.buildWebManifest();
    await reply
      .header("Content-Type", "application/manifest+json; charset=utf-8")
      .header("Cache-Control", "no-cache")
      .send(manifest);
  }
}
