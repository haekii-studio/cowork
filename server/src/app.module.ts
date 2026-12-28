import { Module } from "@nestjs/common";
import { AssistantModule } from "./modules/assistant";
import { AuditModule } from "./modules/audit";
import { BrandingModule } from "./modules/branding";
import { CalendarModule } from "./modules/calendar";
import { CatalogModule } from "./modules/catalog";
import { FeedModule } from "./modules/feed";
import { IdentityModule } from "./modules/identity";
import { McpModule } from "./modules/mcp";
import { MessagingModule } from "./modules/messaging";
import { NotificationsModule } from "./modules/notifications";
import { OntologyModule } from "./modules/ontology";
import { StorageModule } from "./modules/storage";
import { DatabaseModule } from "./shared/persistence/database.module";
import { HealthController } from "./shared/web/health.controller";

@Module({
  imports: [
    DatabaseModule,
    IdentityModule,
    AuditModule,
    StorageModule,
    NotificationsModule,
    CalendarModule,
    BrandingModule,
    OntologyModule,
    CatalogModule,
    FeedModule,
    AssistantModule,
    MessagingModule,
    McpModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
