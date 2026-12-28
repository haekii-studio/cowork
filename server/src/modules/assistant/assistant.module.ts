import { Module } from "@nestjs/common";
import { BrandingModule } from "../branding";
import { CatalogModule } from "../catalog";
import { FeedModule } from "../feed";
import { IdentityModule } from "../identity";
import { NotificationsModule } from "../notifications";
import { OntologyModule } from "../ontology";
import { AssistantFacadeImpl } from "./application/assistant.facade.impl";
import { ASSISTANT_QUERY } from "./application/assistant.query";
import { BuilderTesterController } from "./application/builder-tester/builder-tester.controller";
import { BuilderTesterService } from "./application/builder-tester/builder-tester.service";
import { AssistantToolBuilder } from "./application/chat/assistant-tool.builder";
import { AssistantController } from "./application/chat/assistant.controller";
import { AssistantService } from "./application/chat/assistant.service";
import { PluginBindingController } from "./application/plugin-binding/plugin-binding.controller";
import { PluginBindingService } from "./application/plugin-binding/plugin-binding.service";
import { LlmProviderController } from "./application/provider/llm-provider.controller";
import { LlmProviderService } from "./application/provider/llm-provider.service";
import { ASSISTANT_FACADE_TOKEN } from "./assistant.facade";
import { AGENT_RUNTIME_PORT } from "./domain/agent-runtime.port";
import { ASSISTANT_REPOSITORY } from "./domain/assistant.repository";
import { EXTERNAL_MCP_CLIENT_PORT } from "./domain/external-mcp-client.port";
import { LLM_PROVIDER_REPOSITORY } from "./domain/provider/llm-provider.repository";
import { AiSdkMcpClient } from "./infrastructure/ai-sdk-mcp.client";
import { DrizzleAssistantQuery } from "./infrastructure/drizzle-assistant.query";
import { DrizzleAssistantRepository } from "./infrastructure/drizzle-assistant.repository";
import { DrizzleLlmProviderRepository } from "./infrastructure/drizzle-llm-provider.repository";
import { ExternalAcpAgentRuntime } from "./infrastructure/external-acp-agent.runtime";
import { LlmModelDiscoveryClient } from "./infrastructure/llm-model-discovery.client";
import { RoutingAgentRuntime } from "./infrastructure/routing-agent.runtime";
import { VercelAiAgentRuntime } from "./infrastructure/vercel-ai-agent.runtime";

@Module({
  imports: [
    IdentityModule,
    BrandingModule,
    NotificationsModule,
    OntologyModule,
    CatalogModule,
    FeedModule,
  ],
  controllers: [
    AssistantController,
    LlmProviderController,
    PluginBindingController,
    BuilderTesterController,
  ],
  providers: [
    { provide: LLM_PROVIDER_REPOSITORY, useClass: DrizzleLlmProviderRepository },
    { provide: ASSISTANT_REPOSITORY, useClass: DrizzleAssistantRepository },
    { provide: ASSISTANT_QUERY, useClass: DrizzleAssistantQuery },
    VercelAiAgentRuntime,
    ExternalAcpAgentRuntime,
    { provide: AGENT_RUNTIME_PORT, useClass: RoutingAgentRuntime },
    { provide: EXTERNAL_MCP_CLIENT_PORT, useClass: AiSdkMcpClient },
    AssistantToolBuilder,
    LlmModelDiscoveryClient,
    LlmProviderService,
    AssistantService,
    PluginBindingService,
    BuilderTesterService,
    { provide: ASSISTANT_FACADE_TOKEN, useClass: AssistantFacadeImpl },
  ],
  exports: [ASSISTANT_FACADE_TOKEN],
})
export class AssistantModule {}
