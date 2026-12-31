import type { AuthPrincipal } from "../identity";
import type { AgentRuntimeTool } from "./domain/agent-runtime.port";

/**
 * messaging 등 상위 바운디드 컨텍스트가 순환 의존 없이 내부 비서 도구와
 * 승인 후 실행기를 등록할 수 있게 해 주는 확장 SPI 레지스트리입니다.
 */
export class AssistantToolRegistry {
  private readonly providers: AssistantToolProvider[] = [];

  register(provider: AssistantToolProvider): void {
    const exists = this.providers.some((item) => item === provider || item.id === provider.id);
    if (!exists) {
      this.providers.push(provider);
    }
  }

  listProviderIds(): string[] {
    return this.providers.map((item) => item.id);
  }

  buildRegisteredTools(context: AssistantToolBuildContext): AgentRuntimeTool[] {
    const tools: AgentRuntimeTool[] = [];
    for (const provider of this.providers) {
      const provided = provider.buildTools(context);
      for (const tool of provided) {
        tools.push(tool);
      }
    }
    return tools;
  }

  async executeApprovedTool(
    input: AssistantApprovedToolExecutionInput,
  ): Promise<AssistantApprovedToolExecutionResult | null> {
    for (const provider of this.providers) {
      if (!provider.executeApprovedTool) continue;
      const result = await provider.executeApprovedTool(input);
      if (result !== null) {
        return result;
      }
    }
    return null;
  }
}

export interface AssistantToolApprovalProposal {
  toolName: string;
  title: string;
  summary: string;
  toolArgs: Record<string, unknown>;
}

export type AssistantToolApprovalHandler = (
  proposal: AssistantToolApprovalProposal,
  message: string,
) => Promise<{
  __coworkApprovalRequired: true;
  approvalId: string;
  message: string;
}>;

export interface AssistantToolBuildContext {
  principal: AuthPrincipal;
  threadId: string;
  includeWriteApprovalTools: boolean;
  roomMemoryRoomId?: string | null;
  requestApproval: AssistantToolApprovalHandler;
}

export interface AssistantApprovedToolExecutionInput {
  principal: AuthPrincipal;
  toolName: string;
  toolArgs: Record<string, unknown>;
}

export interface AssistantApprovedToolExecutionResult {
  summary: string;
}

export interface AssistantToolProvider {
  readonly id: string;
  buildTools(context: AssistantToolBuildContext): AgentRuntimeTool[];
  executeApprovedTool?(
    input: AssistantApprovedToolExecutionInput,
  ): Promise<AssistantApprovedToolExecutionResult | null>;
}
