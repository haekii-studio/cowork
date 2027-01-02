import "reflect-metadata";
import fastifyCookie from "@fastify/cookie";
import fastifyWebsocket from "@fastify/websocket";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.module";
import { BRANDING_FACADE_TOKEN, type BrandingFacade } from "./modules/branding";
import { MessagingWsGateway } from "./modules/messaging";
import { getEnv } from "./shared/config/env";
import { ProblemDetailsExceptionFilter } from "./shared/web/problem-details.filter";
import { registerSpaStaticAssets } from "./shared/web/spa-fallback";
import { registerTraceIdHook } from "./shared/web/trace-id.context";

export async function createFellowApp(): Promise<NestFastifyApplication> {
  const env = getEnv();
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    // 다중 파일·바이너리 스킬 폴더 업로드를 수용하기 위해 본문 상한을 24MB로 설정하고, 웹훅 HMAC 서명 검증을 위해 rawBody를 활성화한다.
    new FastifyAdapter({ logger: false, bodyLimit: 24 * 1024 * 1024, trustProxy: true }),
    { rawBody: true },
  );

  const fastify = app.getHttpAdapter().getInstance();
  registerTraceIdHook(fastify);

  // 모든 HTTP 응답에 기본 보안 헤더를 부여해 클릭재킹·MIME 스니핑·스크립트 삽입을 방어합니다.
  fastify.addHook("onSend", async (_req, reply, payload) => {
    if (!reply.hasHeader("x-content-type-options")) {
      reply.header("X-Content-Type-Options", "nosniff");
    }
    if (!reply.hasHeader("x-frame-options")) {
      reply.header("X-Frame-Options", "SAMEORIGIN");
    }
    if (!reply.hasHeader("referrer-policy")) {
      reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
    }
    if (!reply.hasHeader("content-security-policy")) {
      reply.header(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data: https:; connect-src 'self' ws: wss: https:; frame-src 'self' https: http:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'",
      );
    }
    return payload;
  });

  await app.register(fastifyCookie);
  await app.register(fastifyWebsocket);
  app.get(MessagingWsGateway).registerRoute(fastify);

  const allowedOrigins = Array.from(
    new Set([
      ...env.WEB_ORIGIN.split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      "fellow://app",
      "fellow-dev://app",
      "cowork://app",
      "cowork-dev://app",
      "coop://app",
      "coop-dev://app",
    ]),
  );

  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    exposedHeaders: ["X-Trace-Id"],
  });

  const spaIndexHtml = await registerSpaStaticAssets(fastify, env.FELLOW_STATIC_DIR);
  const brandingFacade = app.get<BrandingFacade>(BRANDING_FACADE_TOKEN);
  app.useGlobalFilters(
    new ProblemDetailsExceptionFilter(spaIndexHtml, (html) => brandingFacade.renderSpaHtml(html)),
  );

  const openApiConfig = new DocumentBuilder()
    .setTitle("Fellow API")
    .setDescription("셀프호스트 팀 워크스페이스 · 온톨로지 허브 · 에이전트 · Remote MCP API")
    .setVersion("0.3.6")
    .addBearerAuth()
    .addCookieAuth("fellow_session")
    .build();
  const openApiDocument = SwaggerModule.createDocument(app, openApiConfig);

  // 프론트엔드 계약 단일 원본(/api/v1/openapi.json) 노출
  fastify.get("/api/v1/openapi.json", async () => openApiDocument);
  if (env.NODE_ENV !== "production") {
    SwaggerModule.setup("api/v1/docs", app, openApiDocument);
  }

  app.enableShutdownHooks();

  return app;
}

async function bootstrap(): Promise<void> {
  const env = getEnv();
  const app = await createFellowApp();
  await app.listen(env.PORT, "0.0.0.0");
  Logger.log(
    `Fellow 서버가 http://0.0.0.0:${env.PORT} 에서 기동되었습니다 (NestJS 12 + Fastify 5).`,
    "Bootstrap",
  );
}

if (require.main === module) {
  bootstrap().catch((err: unknown) => {
    console.error("[fellow:server] 기동 실패:", err);
    process.exit(1);
  });
}
