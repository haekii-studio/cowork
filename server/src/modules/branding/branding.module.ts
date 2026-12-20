import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity";
import { BrandingController } from "./application/branding.controller";
import { BrandingFacadeImpl } from "./application/branding.facade.impl";
import { BRANDING_QUERY_TOKEN } from "./application/branding.query";
import { BrandingService } from "./application/branding.service";
import { ManifestController } from "./application/manifest.controller";
import { SmtpController } from "./application/smtp/smtp.controller";
import { SmtpSettingsService } from "./application/smtp/smtp.service";
import { BRANDING_FACADE_TOKEN } from "./branding.facade";
import { BRANDING_ASSET_STORAGE } from "./domain/branding-asset.storage";
import { SMTP_SETTINGS_REPOSITORY_TOKEN } from "./domain/smtp-settings.repository";
import { WORKSPACE_BRANDING_REPOSITORY } from "./domain/workspace-branding.repository";
import { DrizzleBrandingQuery } from "./infrastructure/drizzle-branding.query";
import { DrizzleSmtpSettingsRepository } from "./infrastructure/drizzle-smtp-settings.repository";
import { DrizzleWorkspaceBrandingRepository } from "./infrastructure/drizzle-workspace-branding.repository";
import { LocalBrandingAssetStorage } from "./infrastructure/local-branding-asset.storage";

@Module({
  imports: [IdentityModule],
  controllers: [BrandingController, ManifestController, SmtpController],
  providers: [
    BrandingService,
    SmtpSettingsService,
    DrizzleBrandingQuery,
    DrizzleWorkspaceBrandingRepository,
    DrizzleSmtpSettingsRepository,
    LocalBrandingAssetStorage,
    {
      provide: BRANDING_QUERY_TOKEN,
      useExisting: DrizzleBrandingQuery,
    },
    {
      provide: WORKSPACE_BRANDING_REPOSITORY,
      useExisting: DrizzleWorkspaceBrandingRepository,
    },
    {
      provide: SMTP_SETTINGS_REPOSITORY_TOKEN,
      useExisting: DrizzleSmtpSettingsRepository,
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
