import { Module } from "@nestjs/common";
import { AssistantModule } from "./modules/assistant";
import { BrandingModule } from "./modules/branding";
import { CatalogModule } from "./modules/catalog";
import { FeedModule } from "./modules/feed";
import { IdentityModule } from "./modules/identity";
import { McpModule } from "./modules/mcp";
import { OntologyModule } from "./modules/ontology";
import { DatabaseModule } from "./shared/persistence/database.module";
import { HealthController } from "./shared/web/health.controller";

@Module({
  imports: [
    DatabaseModule,
    IdentityModule,
    BrandingModule,
    OntologyModule,
    CatalogModule,
    FeedModule,
    AssistantModule,
    McpModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
