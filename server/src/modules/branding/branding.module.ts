import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity";
import { BrandingController } from "./application/branding.controller";
import { BrandingFacadeImpl } from "./application/branding.facade.impl";
import { BrandingService } from "./application/branding.service";
import { ManifestController } from "./application/manifest.controller";
import { BRANDING_FACADE_TOKEN } from "./branding.facade";
import { BRANDING_ASSET_STORAGE } from "./domain/branding-asset.storage";
import { WORKSPACE_BRANDING_REPOSITORY } from "./domain/workspace-branding.repository";
import { DrizzleWorkspaceBrandingRepository } from "./infrastructure/drizzle-workspace-branding.repository";
import { LocalBrandingAssetStorage } from "./infrastructure/local-branding-asset.storage";

@Module({
  imports: [IdentityModule],
  controllers: [BrandingController, ManifestController],
  providers: [
    BrandingService,
    DrizzleWorkspaceBrandingRepository,
    LocalBrandingAssetStorage,
    {
      provide: WORKSPACE_BRANDING_REPOSITORY,
      useExisting: DrizzleWorkspaceBrandingRepository,
    },
    {
      provide: BRANDING_ASSET_STORAGE,
      useExisting: LocalBrandingAssetStorage,
    },
    {
      provide: BRANDING_FACADE_TOKEN,
      useClass: BrandingFacadeImpl,
    },
  ],
  exports: [BRANDING_FACADE_TOKEN],
})
export class BrandingModule {}
