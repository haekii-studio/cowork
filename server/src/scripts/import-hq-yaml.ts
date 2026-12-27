import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { AppModule } from "../app.module";
import { OntologyService } from "../modules/ontology/application/ontology.service";

const TARGET_YAML_FILES = [
  "map/infra.yaml",
  "map/products.yaml",
  "map/policies.yaml",
  "map/roles.yaml",
  "map/glossary.yaml",
];

/**
 * 기존 정적 hq 저장소의 map/*.yaml 파일들을 읽어 Cowork PostgreSQL 레이어 1 DB로 일괄 임포트합니다.
 * 사용 예: pnpm import:hq -- /path/to/hq
 */
async function main(): Promise<void> {
  const sourceDir = process.argv[2];
  if (!sourceDir) {
    console.error("사용법: pnpm import:hq <hq-directory-path>");
    process.exit(1);
  }

  const absRoot = path.resolve(sourceDir);
  const files: Array<{ filename: string; content: string }> = [];

  for (const rel of TARGET_YAML_FILES) {
    const abs = path.join(absRoot, rel);
    if (fs.existsSync(abs)) {
      files.push({ filename: rel, content: fs.readFileSync(abs, "utf8") });
    }
  }

  if (files.length === 0) {
    console.error(`대상 YAML 파일을 찾을 수 없습니다: ${absRoot}`);
    process.exit(1);
  }

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(),
    { logger: ["error", "warn"] },
  );
  try {
    const ontologyService = app.get(OntologyService);
    const result = await ontologyService.importSeedYaml(files, null);
    console.log(
      `[cowork:import:hq] 완료 — 생성 ${result.created}건, 갱신 ${result.updated}건, 경고 ${result.warnings.length}건`,
    );
    for (const w of result.warnings) {
      console.warn(`  - ${w}`);
    }
  } finally {
    await app.close();
  }
}

main().catch((err: unknown) => {
  console.error("[cowork:import:hq] 실패:", err);
  process.exit(1);
});
