import fs from "node:fs";
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import { ZodError } from "zod";
import { DomainRuleViolation } from "../domain/domain-rule-violation";
import { BusinessException } from "../error/business-exception";
import { CommonErrorCode } from "../error/error-code";
import { httpStatusTitle, type ProblemDetails } from "../error/problem-details";
import { getCurrentTraceId } from "./trace-id.context";

@Catch()
export class ProblemDetailsExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsExceptionFilter.name);
  private readonly spaTemplateHtml: string | null;

  constructor(
    private readonly spaIndexHtmlPath: string | null = null,
    private readonly renderSpaHtml?: (templateHtml: string) => Promise<string>,
  ) {
    this.spaTemplateHtml =
      spaIndexHtmlPath && fs.existsSync(spaIndexHtmlPath)
        ? fs.readFileSync(spaIndexHtmlPath, "utf8")
        : null;
  }

  async catch(exception: unknown, host: ArgumentsHost): Promise<void> {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<FastifyRequest>();
    const reply = ctx.getResponse<FastifyReply>();
    const traceId = getCurrentTraceId();

    const problem = this.toProblemDetails(exception, traceId);

    // 프로덕션 단일 컨테이너 SPA 폴백 (비-API 404 GET/HEAD -> 동적 브랜딩 index.html)
    if (
      problem.status === 404 &&
      this.spaIndexHtmlPath &&
      (request.method === "GET" || request.method === "HEAD")
    ) {
      const urlPath = request.url.split("?")[0] ?? "/";
      const isApiOrMcp =
        urlPath.startsWith("/api/") ||
        urlPath === "/api" ||
        urlPath.startsWith("/mcp") ||
        urlPath.startsWith("/.well-known/");
      if (!isApiOrMcp && !reply.sent) {
        const baseHtml = this.spaTemplateHtml ?? fs.readFileSync(this.spaIndexHtmlPath, "utf8");
        const renderedHtml = this.renderSpaHtml ? await this.renderSpaHtml(baseHtml) : baseHtml;
        await reply
          .status(200)
          .header("Content-Type", "text/html; charset=utf-8")
          .header("Cache-Control", "no-cache")
          .header("X-Trace-Id", traceId)
          .send(renderedHtml);
        return;
      }
    }

    if (problem.status >= 500) {
      this.logger.error(
        `[traceId=${traceId}] ${problem.code}: ${problem.detail}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    } else if (problem.status === 409) {
      this.logger.warn(`[traceId=${traceId}] ${problem.code}: ${problem.detail}`);
    }

    if (reply.sent) {
      return;
    }

    void reply
      .status(problem.status)
      .header("Content-Type", "application/problem+json; charset=utf-8")
      .header("X-Trace-Id", traceId)
      .send(problem);
  }

  private toProblemDetails(exception: unknown, traceId: string): ProblemDetails {
    if (exception instanceof BusinessException) {
      return {
        title: httpStatusTitle(exception.errorCode.httpStatus),
        status: exception.errorCode.httpStatus,
        detail: exception.message,
        code: exception.errorCode.code,
        traceId,
        ...(exception.fieldErrors && exception.fieldErrors.length > 0
          ? { errors: exception.fieldErrors }
          : {}),
      };
    }

    if (exception instanceof DomainRuleViolation) {
      return {
        title: httpStatusTitle(400),
        status: 400,
        detail: exception.message,
        code: CommonErrorCode.INVALID_REQUEST.code,
        traceId,
        errors: exception.violations.map((v) => ({
          field: v.field ?? "domain",
          message: v.message,
        })),
      };
    }

    if (exception instanceof ZodError) {
      return {
        title: httpStatusTitle(400),
        status: 400,
        detail: CommonErrorCode.INVALID_REQUEST.defaultMessage,
        code: CommonErrorCode.INVALID_REQUEST.code,
        traceId,
        errors: exception.issues.map((issue) => ({
          field: issue.path.join(".") || "body",
          message: issue.message,
        })),
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const res = exception.getResponse();
      const detail =
        typeof res === "string"
          ? res
          : typeof (res as Record<string, unknown>).message === "string"
            ? ((res as Record<string, unknown>).message as string)
            : httpStatusTitle(status);
      const code =
        status === 401
          ? CommonErrorCode.UNAUTHORIZED.code
          : status === 403
            ? CommonErrorCode.FORBIDDEN.code
            : status === 404
              ? CommonErrorCode.NOT_FOUND.code
              : status === 409
                ? CommonErrorCode.CONFLICT.code
                : status >= 500
                  ? CommonErrorCode.INTERNAL_ERROR.code
                  : CommonErrorCode.INVALID_REQUEST.code;
      return {
        title: httpStatusTitle(status),
        status,
        detail,
        code,
        traceId,
      };
    }

    // PostgreSQL 입력 형식 오류(22P02: 잘못된 UUID 등, 22021: NUL 바이트/UTF-8 인코딩 오류)는 500 대신 400으로 매핑합니다.
    const pgCode = this.extractPgErrorCode(exception);
    if (pgCode === "22P02" || pgCode === "22021") {
      return {
        title: httpStatusTitle(400),
        status: 400,
        detail:
          pgCode === "22P02"
            ? "요청 식별자 또는 입력 형식이 올바르지 않습니다."
            : "허용되지 않는 제어 문자(NUL 등)가 포함되어 있습니다.",
        code: CommonErrorCode.INVALID_REQUEST.code,
        traceId,
      };
    }

    return {
      title: httpStatusTitle(500),
      status: 500,
      detail: CommonErrorCode.INTERNAL_ERROR.defaultMessage,
      code: CommonErrorCode.INTERNAL_ERROR.code,
      traceId,
    };
  }

  private extractPgErrorCode(exception: unknown): string | null {
    if (!exception || typeof exception !== "object") return null;
    const obj = exception as { code?: unknown; cause?: unknown };
    if (typeof obj.code === "string") return obj.code;
    if (obj.cause && typeof obj.cause === "object") {
      const causeCode = (obj.cause as { code?: unknown }).code;
      if (typeof causeCode === "string") return causeCode;
    }
    return null;
  }
}
