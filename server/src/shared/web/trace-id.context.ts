import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

const traceStorage = new AsyncLocalStorage<string>();

export function getCurrentTraceId(): string {
  return traceStorage.getStore() ?? crypto.randomUUID();
}

/**
 * 모든 Fastify 요청 진입 시 고유 traceId를 발급해 AsyncLocalStorage와 X-Trace-Id 응답 헤더에 바인딩합니다.
 */
export function registerTraceIdHook(fastify: FastifyInstance): void {
  fastify.addHook("onRequest", (req: FastifyRequest, reply: FastifyReply, done) => {
    const rawHeader = req.headers["x-trace-id"];
    const incoming = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    const traceId = incoming && incoming.trim().length > 0 ? incoming.trim() : crypto.randomUUID();
    reply.header("X-Trace-Id", traceId);
    traceStorage.run(traceId, () => {
      done();
    });
  });
}
