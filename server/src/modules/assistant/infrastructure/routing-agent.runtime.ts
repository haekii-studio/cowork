import { Inject, Injectable } from "@nestjs/common";
import type {
  AgentRuntimePort,
  AgentStreamEvent,
  AgentTurnRequest,
} from "../domain/agent-runtime.port";
import { ExternalAcpAgentRuntime } from "./external-acp-agent.runtime";
import { VercelAiAgentRuntime } from "./vercel-ai-agent.runtime";

/**
 * 에이전트 프로필의 실행 엔진 설정에 따라 내장 Vercel AI SDK 런타임과
 * 외부 ACP 워커 어댑터를 투명하게 분기하는 라우팅 구현체입니다.
 */
@Injectable()
export class RoutingAgentRuntime implements AgentRuntimePort {
  constructor(
    @Inject(VercelAiAgentRuntime) private readonly builtinRuntime: VercelAiAgentRuntime,
    @Inject(ExternalAcpAgentRuntime) private readonly acpRuntime: ExternalAcpAgentRuntime,
  ) {}

  streamTurn(request: AgentTurnRequest): AsyncIterable<AgentStreamEvent> {
    if (request.externalWorker) {
      return this.acpRuntime.streamTurn(request);
    }
    return this.builtinRuntime.streamTurn(request);
  }
}
