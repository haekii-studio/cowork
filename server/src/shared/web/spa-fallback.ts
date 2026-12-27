import fs from "node:fs";
import path from "node:path";
import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";

/**
 * 프로덕션 단일 컨테이너(cowork-app)에서 빌드된 web/dist 정적 에셋을 서빙합니다.
 * SPA 폴백(index.html)은 NestJS 12 Fastify NotFoundHandler와 충돌하지 않도록
 * ProblemDetailsExceptionFilter에서 비-API 404 GET 요청에 대해 처리합니다.
 */
export async function registerSpaStaticAssets(
  fastify: FastifyInstance,
  staticDir?: string,
): Promise<string | null> {
  if (!staticDir) return null;
  const resolvedRoot = path.resolve(staticDir);
  const indexHtml = path.join(resolvedRoot, "index.html");
  if (!fs.existsSync(indexHtml)) {
    return null;
  }

  await fastify.register(fastifyStatic, {
    root: resolvedRoot,
    prefix: "/",
    wildcard: false,
    index: false,
  });

  return indexHtml;
}
