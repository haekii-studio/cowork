import "reflect-metadata";
import fs from "node:fs";
import path from "node:path";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { AppModule } from "../app.module";

/**
 * DB 연결 없이 OpenAPI 스키마 문서를 파일로 출력합니다.
 * 프론트엔드(web/) 타입 계약 동기화에 사용합니다.
 */
async function main(): Promise<void> {
  process.env.NODE_ENV = "test";
  const outPath = path.resolve(process.argv[2] ?? "./openapi.json");
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(),
    { logger: false },
  );

  try {
    const config = new DocumentBuilder()
      .setTitle("Cowork API")
      .setDescription("셀프호스트 팀 워크스페이스 · 온톨로지 허브 · 에이전트 · Remote MCP API")
      .setVersion("0.1.0")
      .addBearerAuth()
      .addCookieAuth("cowork_session")
      .build();
    const doc = SwaggerModule.createDocument(app, config);
    fs.writeFileSync(outPath, JSON.stringify(doc, null, 2), "utf8");
    console.log(`[cowork:openapi] 스키마 출력 완료: ${outPath}`);
  } finally {
    await app.close();
  }
}

main().catch((err: unknown) => {
  console.error("[cowork:openapi] 출력 실패:", err);
  process.exit(1);
});
