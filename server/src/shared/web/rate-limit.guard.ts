import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  Optional,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { FastifyReply, FastifyRequest } from "fastify";
import { CLOCK_TOKEN, type Clock } from "../domain/clock";
import { BusinessException } from "../error/business-exception";
import { CommonErrorCode } from "../error/error-code";

/**
 * 외부 의존성 없는 인메모리 고정 윈도우 요청 제한 가드입니다.
 * 인증·동적 클라이언트 등록 경로의 무차별 대입 공격을 IP 기준으로 완화합니다.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  static readonly METADATA_KEY = "fellow:rate_limit";
  private static readonly MAX_BUCKETS = 10_000;
  private static readonly DEFAULT_OPTIONS: RateLimitOptions = {
    bucket: "default",
    max: 60,
    windowMs: 60_000,
  };

  private readonly buckets = new Map<string, RateLimitBucket>();

  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Optional() @Inject(CLOCK_TOKEN) private readonly clock?: Clock,
  ) {}

  static limit(options: RateLimitOptions): MethodDecorator {
    return SetMetadata(RateLimitGuard.METADATA_KEY, options);
  }

  canActivate(context: ExecutionContext): boolean {
    if (RateLimitGuard.isDisabled()) {
      return true;
    }

    const options =
      this.reflector.getAllAndOverride<RateLimitOptions | undefined>(
        RateLimitGuard.METADATA_KEY,
        [context.getHandler(), context.getClass()],
      ) ?? RateLimitGuard.DEFAULT_OPTIONS;

    const http = context.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    const ip = request.ip || "unknown";
    const key = `${options.bucket}:${ip}`;
    const nowMs = this.clock ? this.clock.now().getTime() : Date.now();

    const existing = this.buckets.get(key);
    if (!existing || existing.resetAtMs <= nowMs) {
      if (existing) {
        this.buckets.delete(key);
      } else if (this.buckets.size >= RateLimitGuard.MAX_BUCKETS) {
        this.pruneExpired(nowMs);
        if (this.buckets.size >= RateLimitGuard.MAX_BUCKETS) {
          const oldestKey = this.buckets.keys().next().value;
          if (oldestKey) this.buckets.delete(oldestKey);
        }
      }
      this.buckets.set(key, { count: 1, resetAtMs: nowMs + options.windowMs });
      return true;
    }

    if (existing.count >= options.max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000));
      if (reply && typeof reply.header === "function") {
        reply.header("Retry-After", String(retryAfterSeconds));
      }
      throw new BusinessException(
        CommonErrorCode.RATE_LIMITED,
        `요청이 너무 많습니다. ${retryAfterSeconds}초 후 다시 시도해 주세요.`,
      );
    }

    existing.count += 1;
    return true;
  }

  private pruneExpired(nowMs: number): void {
    for (const [key, entry] of this.buckets.entries()) {
      if (entry.resetAtMs <= nowMs) {
        this.buckets.delete(key);
      }
    }
  }

  private static isDisabled(): boolean {
    return (
      process.env.FELLOW_DISABLE_RATE_LIMIT === "true" ||
      process.env.COWORK_DISABLE_RATE_LIMIT === "true" ||
      process.env.COOP_DISABLE_RATE_LIMIT === "true" ||
      process.env.DEN_DISABLE_RATE_LIMIT === "true" ||
      process.env.NODE_ENV === "test"
    );
  }
}

export interface RateLimitOptions {
  readonly bucket: string;
  readonly max: number;
  readonly windowMs: number;
}

interface RateLimitBucket {
  count: number;
  resetAtMs: number;
}
