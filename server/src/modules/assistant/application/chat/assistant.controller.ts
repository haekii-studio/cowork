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
import { ValidatedBody } from "../../../../shared/web/zod-validation";
import { AuthGuard, CurrentPrincipal, type AuthPrincipal } from "../../../identity";
import type {
  AssistantApprovalView,
  AssistantMemoryView,
  AssistantProfileView,
  AssistantThreadDetailView,
  AssistantThreadSummaryView,
} from "../assistant.views";
import {
  CreateMemoryRequest,
  CreateThreadRequest,
  DecideApprovalRequest,
  EquipCatalogItemRequest,
  SendMessageRequest,
  UpdateAssistantProfileRequest,
} from "./assistant.requests";
import { AssistantService } from "./assistant.service";

@ApiTags("assistant")
@Controller("api/v1/assistant")
@UseGuards(AuthGuard)
export class AssistantController {
  constructor(@Inject(AssistantService) private readonly service: AssistantService) {}

  @Get("profile")
  @ApiOperation({ summary: "내 1:1 개인 비서 프로필 · 활성 LLM 상태 · 장착 목록 조회" })
  getProfile(@CurrentPrincipal() principal: AuthPrincipal): Promise<AssistantProfileView> {
    return this.service.getProfile(principal);
  }

  @Patch("profile")
  @HttpCode(200)
  @ApiOperation({ summary: "개인 비서 이름 · 개인 지침 · 선호 LLM 모델 수정" })
  updateProfile(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(UpdateAssistantProfileRequest) body: UpdateAssistantProfileRequest,
  ): Promise<AssistantProfileView> {
    return this.service.updateProfile(principal, body);
  }

  @Post("equipments")
  @HttpCode(201)
  @ApiOperation({ summary: "마켓스토어 스킬 또는 승인 원격 MCP 장착" })
  equip(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(EquipCatalogItemRequest) body: EquipCatalogItemRequest,
  ): Promise<AssistantProfileView> {
    return this.service.equipItem(principal, body);
  }

  @Delete("equipments/:canonicalKey")
  @HttpCode(200)
  @ApiOperation({ summary: "장착된 스킬 또는 원격 MCP 해제" })
  unequip(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("canonicalKey") canonicalKey: string,
  ): Promise<AssistantProfileView> {
    return this.service.unequipItem(principal, canonicalKey);
  }

  @Get("memories")
  @ApiOperation({ summary: "내 개인 장기 기억 목록 조회 (본인 전용)" })
  listMemories(@CurrentPrincipal() principal: AuthPrincipal): Promise<AssistantMemoryView[]> {
    return this.service.listMemories(principal);
  }

  @Post("memories")
  @HttpCode(201)
  @ApiOperation({ summary: "개인 장기 기억 항목 수동 추가 (본인 전용)" })
  createMemory(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateMemoryRequest) body: CreateMemoryRequest,
  ): Promise<AssistantMemoryView> {
    return this.service.createMemory(principal, body);
  }

  @Delete("memories/:memoryId")
  @HttpCode(204)
  @ApiOperation({ summary: "개인 장기 기억 삭제 (본인 전용)" })
  async deleteMemory(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("memoryId") memoryId: string,
  ): Promise<void> {
    await this.service.deleteMemory(principal, memoryId);
  }

  @Get("threads")
  @ApiOperation({ summary: "내 1:1 대화 스레드 목록 조회" })
  listThreads(@CurrentPrincipal() principal: AuthPrincipal): Promise<AssistantThreadSummaryView[]> {
    return this.service.listThreads(principal);
  }

  @Post("threads")
  @HttpCode(201)
  @ApiOperation({ summary: "새 1:1 대화 스레드 생성" })
  createThread(
    @CurrentPrincipal() principal: AuthPrincipal,
    @ValidatedBody(CreateThreadRequest) body: CreateThreadRequest,
  ): Promise<AssistantThreadSummaryView> {
    return this.service.createThread(principal, body);
  }

  @Get("threads/:threadId")
  @ApiOperation({ summary: "1:1 대화 스레드 상세(메시지 · 승인 카드) 조회" })
  getThread(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("threadId") threadId: string,
  ): Promise<AssistantThreadDetailView> {
    return this.service.getThreadDetail(principal, threadId);
  }

  @Delete("threads/:threadId")
  @HttpCode(204)
  @ApiOperation({ summary: "1:1 대화 스레드 삭제" })
  async deleteThread(
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param("threadId") threadId: string,
  ): Promise<void> {
    await this.service.deleteThread(principal, threadId);
  }

  @Post("threads/:threadId/messages/stream")
  @ApiOperation({ summary: "1:1 개인 비서 메시지 전송 및 SSE 스트리밍 응답" })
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
