import { Module } from "@nestjs/common";
import { CatalogModule } from "./modules/catalog";
import { IdentityModule } from "./modules/identity";
import { McpModule } from "./modules/mcp";
import { OntologyModule } from "./modules/ontology";
import { DatabaseModule } from "./shared/persistence/database.module";
import { HealthController } from "./shared/web/health.controller";

@Module({
  imports: [DatabaseModule, IdentityModule, OntologyModule, CatalogModule, McpModule],
  controllers: [HealthController],
})
export class AppModule {}
