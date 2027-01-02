import fs from "node:fs";
import path from "node:path";
import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";

const NO_STORE_ROOT_FILES = new Set(["sw.js", "registerSW.js", "index.html"]);
const WORKBOX_SW_PATTERN = /^workbox-[A-Za-z0-9_-]+\.js$/;

/**
 * 정적 파일 경로에 맞는 Cache-Control 헤더를 반환합니다.
 * Cloudflare 기본 TTL(4시간)이 SW·엔트리 파일을 덮어쓰지 않도록 명시적으로 지정합니다.
 */
export function resolveStaticCacheControl(resolvedRoot: string, filePath: string): string {
  const relativePath = path.relative(resolvedRoot, filePath).split(path.sep).join("/");
  if (NO_STORE_ROOT_FILES.has(relativePath) || WORKBOX_SW_PATTERN.test(relativePath)) {
    return "no-cache, no-store, must-revalidate";
  }
  if (relativePath.startsWith("assets/")) {
    return "public, max-age=31536000, immutable";
  }
  return "no-cache";
}

/**
 * 프로덕션 단일 컨테이너(fellow-app)에서 빌드된 web/dist 정적 에셋을 서빙합니다.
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
    cacheControl: false,
    setHeaders(reply, filePath) {
      reply.header("Cache-Control", resolveStaticCacheControl(resolvedRoot, filePath));
    },
  });

  return indexHtml;
}
