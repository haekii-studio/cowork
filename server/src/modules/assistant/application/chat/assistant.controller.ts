import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { FastifyReply, FastifyRequest } from "fastify";
import { getEnv } from "../../../../shared/config/env";
import { getCurrentTraceId } from "../../../../shared/web/trace-id.context";
import { ValidatedBody, ValidatedQuery } from "../../../../shared/web/zod-validation";
import { AuthGuard, CurrentPrincipal, type AuthPrincipal } from "../../../identity";
import type {
  AgentContextBudgetView,
  AssistantApprovalView,
  AssistantMemoryView,
  AssistantProfileView,
  AssistantThreadDetailView,
  AssistantThreadSummaryView,
  BotStatsView,
  RunRoutineResultView,
} from "../assistant.views";
import {
  CreateBotRequest,
  CreateMemoryRequest,
  CreateThreadRequest,
  DecideApprovalRequest,
  EquipCatalogItemRequest,
  ListThreadsQuery,
  SendMessageRequest,
  UpdateAssistantProfileRequest,
} from "./assistant.requests";
import { AssistantService } from "./assistant.service";

@ApiTags("assistant")
@Controller("api/v1/assistant")
@UseGuards(AuthGuard)
export class AssistantController {
  constructor(@Inject(AssistantService) private readonly service: AssistantService) {}

  @Get("bots")
  @ApiOperation({ summary: "사용 가능한 기본 및 워크스페이스 에이전트 목록 조회" })
  listBots(@CurrentPrincipal() principal: AuthPrincipal): Promise<AssistantProfileView[]> {
    return this.service.listBots(principal);
  }

  @Post("bots")
  @HttpCode(201)
  @ApiOperation({ summary: "새 에이전트(기본 또는 워크스페이스 에이전트) 생성" })
  createBot(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateBotRequest) body: CreateBotRequest,
  ): Promise<AssistantProfileView> {
    return this.service.createBot(principal, body);
  }

  @Get("bots/:botId")
  @ApiOperation({ summary: "특정 봇 상세 프로필 · 장착 도구 조회" })
  getBot(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("botId") botId: string,
  ): Promise<AssistantProfileView> {
    return this.service.getBot(principal, botId);
  }

  @Patch("bots/:botId")
  @HttpCode(200)
  @ApiOperation({ summary: "봇 외형 · 이름 · 지침 · 루틴 · LLM 모델 수정" })
  updateBot(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("botId") botId: string,
    @ValidatedBody(UpdateAssistantProfileRequest) body: UpdateAssistantProfileRequest,
  ): Promise<AssistantProfileView> {
    return this.service.updateBot(principal, botId, body);
  }

  @Delete("bots/:botId")
  @HttpCode(204)
  @ApiOperation({ summary: "에이전트 소프트 삭제 (기본 에이전트는 삭제 불가)" })
  async deleteBot(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("botId") botId: string,
  ): Promise<void> {
    await this.service.deleteBot(principal, botId);
  }

  @Post("bots/:botId/equipments")
  @HttpCode(201)
  @ApiOperation({ summary: "특정 봇에 스킬 또는 원격 MCP 장착" })
  equipBotItem(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("botId") botId: string,
    @ValidatedBody(EquipCatalogItemRequest) body: EquipCatalogItemRequest,
  ): Promise<AssistantProfileView> {
    return this.service.equipBotItem(principal, botId, body);
  }

  @Delete("bots/:botId/equipments/:canonicalKey")
  @HttpCode(200)
  @ApiOperation({ summary: "특정 봇의 장착 스킬·MCP 해제" })
  unequipBotItem(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("botId") botId: string,
    @Param("canonicalKey") canonicalKey: string,
  ): Promise<AssistantProfileView> {
    return this.service.unequipBotItem(principal, botId, canonicalKey);
  }

  @Get("bots/:botId/memories")
  @ApiOperation({ summary: "특정 봇의 장기 기억 목록 조회" })
  listBotMemories(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("botId") botId: string,
  ): Promise<AssistantMemoryView[]> {
    return this.service.listBotMemories(principal, botId);
  }

  @Post("bots/:botId/memories")
  @HttpCode(201)
  @ApiOperation({ summary: "특정 봇의 장기 기억 수동 추가" })
  createBotMemory(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("botId") botId: string,
    @ValidatedBody(CreateMemoryRequest) body: CreateMemoryRequest,
  ): Promise<AssistantMemoryView> {
    return this.service.createBotMemory(principal, botId, body);
  }

  @Get("bots/:botId/stats")
  @ApiOperation({ summary: "특정 봇의 메모리 용량 · 토큰 사용량 · API 추정 비용 통계 조회" })
  getBotStats(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("botId") botId: string,
  ): Promise<BotStatsView> {
    return this.service.getBotStats(principal, botId);
  }

  @Get("bots/:botId/context-budget")
  @ApiOperation({ summary: "특정 봇의 선택 모델 기준 2트랙 동적 컨텍스트 예산 및 연결 내역 조회" })
  getBotContextBudget(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("botId") botId: string,
  ): Promise<AgentContextBudgetView> {
    return this.service.getBotContextBudget(principal, botId);
  }

  @Post("bots/:botId/routines/:routineId/run")
  @HttpCode(200)
  @ApiOperation({ summary: "봇 루틴 수동 실행 (설정 시 팀 피드 보고서 자동 게시)" })
  runBotRoutine(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("botId") botId: string,
    @Param("routineId") routineId: string,
  ): Promise<RunRoutineResultView> {
    return this.service.runBotRoutine(principal, botId, routineId);
  }

  @Get("profile")
  @ApiOperation({ summary: "기본 에이전트 프로필 · 활성 LLM 상태 · 장착 목록 조회" })
  getProfile(@CurrentPrincipal() principal: AuthPrincipal): Promise<AssistantProfileView> {
    return this.service.getProfile(principal);
  }

  @Patch("profile")
  @HttpCode(200)
  @ApiOperation({ summary: "기본 에이전트 이름 · 응답 지침 · 선호 LLM 모델 수정" })
  updateProfile(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(UpdateAssistantProfileRequest) body: UpdateAssistantProfileRequest,
  ): Promise<AssistantProfileView> {
    return this.service.updateProfile(principal, body);
  }

  @Post("equipments")
  @HttpCode(201)
  @ApiOperation({ summary: "기본 에이전트에 마켓스토어 스킬 또는 승인 원격 MCP 장착" })
  equip(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(EquipCatalogItemRequest) body: EquipCatalogItemRequest,
  ): Promise<AssistantProfileView> {
    return this.service.equipItem(principal, body);
  }

  @Delete("equipments/:canonicalKey")
  @HttpCode(200)
  @ApiOperation({ summary: "기본 에이전트에 장착된 스킬 또는 원격 MCP 해제" })
  unequip(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("canonicalKey") canonicalKey: string,
  ): Promise<AssistantProfileView> {
    return this.service.unequipItem(principal, canonicalKey);
  }

  @Get("memories")
  @ApiOperation({ summary: "기본 에이전트의 장기 기억 목록 조회 (본인 전용)" })
  listMemories(@CurrentPrincipal() principal: AuthPrincipal): Promise<AssistantMemoryView[]> {
    return this.service.listMemories(principal);
  }

  @Post("memories")
  @HttpCode(201)
  @ApiOperation({ summary: "기본 에이전트의 장기 기억 항목 수동 추가 (본인 전용)" })
  createMemory(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateMemoryRequest) body: CreateMemoryRequest,
  ): Promise<AssistantMemoryView> {
    return this.service.createMemory(principal, body);
  }

  @Delete("memories/:memoryId")
  @HttpCode(204)
  @ApiOperation({ summary: "장기 기억 삭제 (소유자 또는 조직 봇 관리자)" })
  async deleteMemory(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("memoryId") memoryId: string,
  ): Promise<void> {
    await this.service.deleteMemory(principal, memoryId);
  }

  @Get("threads")
  @ApiOperation({ summary: "내 대화 스레드 목록 조회 (botId로 봇별 필터 가능)" })
  listThreads(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedQuery(ListThreadsQuery) query: ListThreadsQuery,
  ): Promise<AssistantThreadSummaryView[]> {
    return this.service.listThreads(principal, query.botId);
  }

  @Post("threads")
  @HttpCode(201)
  @ApiOperation({ summary: "새 대화 스레드 생성 (특정 봇 profileId 지정 가능)" })
  createThread(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateThreadRequest) body: CreateThreadRequest,
  ): Promise<AssistantThreadSummaryView> {
    return this.service.createThread(principal, body);
  }

  @Get("threads/:threadId")
  @ApiOperation({ summary: "대화 스레드 상세(메시지 · 승인 카드) 조회" })
  getThread(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("threadId") threadId: string,
  ): Promise<AssistantThreadDetailView> {
    return this.service.getThreadDetail(principal, threadId);
  }

  @Delete("threads/:threadId")
  @HttpCode(204)
  @ApiOperation({ summary: "대화 스레드 삭제" })
  async deleteThread(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("threadId") threadId: string,
  ): Promise<void> {
    await this.service.deleteThread(principal, threadId);
  }

  @Post("threads/:threadId/messages/stream")
  @ApiOperation({ summary: "대화 메시지 전송 및 SSE 스트리밍 응답" })
  async streamMessage(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("threadId") threadId: string,
    @ValidatedBody(SendMessageRequest) body: SendMessageRequest,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    // 사전 검증(스레드 소유권 · LLM 설정 여부)은 SSE 헤더 전송 전 수행해 RFC 9457 오류를 그대로 반환합니다.
    const prepared = await this.service.prepareStreamContext(principal, threadId);

    reply.hijack();
    const raw = reply.raw;
    const headers: Record<string, string> = {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    };

    const traceId = getCurrentTraceId();
    if (traceId) {
      headers["X-Trace-Id"] = traceId;
    }

    const origin = req.headers.origin;
    const allowedOrigins = getEnv()
      .WEB_ORIGIN.split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (origin && allowedOrigins.includes(origin)) {
      headers["Access-Control-Allow-Origin"] = origin;
      headers["Access-Control-Allow-Credentials"] = "true";
      headers["Access-Control-Expose-Headers"] = "X-Trace-Id";
    }

    raw.writeHead(200, headers);

    const abortController = new AbortController();
    const handleClose = () => {
      if (!raw.writableEnded) {
        abortController.abort();
      }
    };
    req.raw.on("close", handleClose);

    const sendEvent = (eventName: string, payload: unknown) => {
      if (raw.writableEnded || raw.destroyed) return;
      raw.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      await this.service.streamTurn(principal, prepared, body.content, {
        onEvent: sendEvent,
        abortSignal: abortController.signal,
      });
    } catch (err) {
      if (!abortController.signal.aborted) {
        const message =
          err instanceof Error ? err.message : "스트리밍 처리 중 오류가 발생했습니다.";
        sendEvent("error", { message });
      }
    } finally {
      req.raw.off("close", handleClose);
      if (!raw.writableEnded) {
        raw.end();
      }
    }
  }

  @Post("approvals/:approvalId/decision")
  @HttpCode(200)
  @ApiOperation({ summary: "쓰기 도구 실행 승인 또는 거절" })
  decideApproval(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("approvalId") approvalId: string,
    @ValidatedBody(DecideApprovalRequest) body: DecideApprovalRequest,
  ): Promise<AssistantApprovalView> {
    return this.service.decideApproval(principal, approvalId, body);
  }
}
