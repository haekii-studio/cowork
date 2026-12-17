import { Module } from "@nestjs/common";
import { CatalogModule } from "../catalog";
import { OntologyModule } from "../ontology";
import { MCP_AUDIT_REPOSITORY_TOKEN } from "./application/mcp-audit.repository";
import { McpController } from "./application/mcp.controller";
import { McpGuardService } from "./application/mcp-guard.service";
import { McpServerFactory } from "./application/mcp-server.factory";
import { DrizzleMcpAuditRepository } from "./infrastructure/drizzle-mcp-audit.repository";

@Module({
  imports: [OntologyModule, CatalogModule],
  controllers: [McpController],
  providers: [
    { provide: MCP_AUDIT_REPOSITORY_TOKEN, useClass: DrizzleMcpAuditRepository },
    McpGuardService,
    McpServerFactory,
  ],
})
export class McpModule {}
