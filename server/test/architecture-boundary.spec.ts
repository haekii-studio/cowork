import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC_ROOT = path.resolve(__dirname, "../src");

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      results.push(full);
    }
  }
  return results;
}

function extractImportSpecifiers(source: string): string[] {
  const specs: string[] = [];
  const regex = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(source)) !== null) {
    if (match[1]) specs.push(match[1]);
  }
  return specs;
}

function toPosixRel(absPath: string): string {
  return path.relative(SRC_ROOT, absPath).split(path.sep).join("/");
}

describe("백엔드 아키텍처 의존 경계 검사", () => {
  const allFiles = collectTsFiles(SRC_ROOT);

  it("모든 바운디드 컨텍스트의 domain/ 계층은 NestJS·Fastify·Drizzle·application·infrastructure에 의존하지 않는다", () => {
    const forbiddenPrefixes = [
      "@nestjs/",
      "drizzle-orm",
      "fastify",
      "@fastify/",
      "pg",
      "@modelcontextprotocol/",
      "ai",
      "@ai-sdk/",
    ];
    const violations: string[] = [];

    for (const file of allFiles) {
      const rel = toPosixRel(file);
      if (!/^modules\/[^/]+\/domain\//.test(rel)) continue;

      const content = fs.readFileSync(file, "utf8");
      for (const spec of extractImportSpecifiers(content)) {
        if (forbiddenPrefixes.some((p) => spec === p || spec.startsWith(p))) {
          violations.push(`${rel} -> 금지된 프레임워크/DB 의존 '${spec}'`);
        }
        if (spec.startsWith(".")) {
          const resolvedRel = toPosixRel(path.resolve(path.dirname(file), spec));
          if (/\/(application|infrastructure)(\/|$)/.test(resolvedRel)) {
            violations.push(`${rel} -> 상위/구현 계층 참조 '${spec}' (${resolvedRel})`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("shared/ 계층은 어떠한 업무 컨텍스트(modules/*)도 참조하지 않는다", () => {
    const violations: string[] = [];

    for (const file of allFiles) {
      const rel = toPosixRel(file);
      if (!rel.startsWith("shared/")) continue;

      const content = fs.readFileSync(file, "utf8");
      for (const spec of extractImportSpecifiers(content)) {
        if (!spec.startsWith(".")) continue;
        const resolvedRel = toPosixRel(path.resolve(path.dirname(file), spec));
        if (resolvedRel.startsWith("modules/")) {
          violations.push(`${rel} -> 컨텍스트 참조 금지 '${spec}'`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("다른 컨텍스트 참조 시 해당 컨텍스트의 루트 공개 계약(index.ts)만 import한다", () => {
    const violations: string[] = [];

    for (const file of allFiles) {
      const rel = toPosixRel(file);
      const match = /^modules\/([^/]+)\//.exec(rel);
      if (!match || !match[1]) continue;
      const myContext = match[1];

      const content = fs.readFileSync(file, "utf8");
      for (const spec of extractImportSpecifiers(content)) {
        if (!spec.startsWith(".")) continue;
        const resolvedRel = toPosixRel(path.resolve(path.dirname(file), spec));
        const targetMatch = /^modules\/([^/]+)(?:\/(.*))?$/.exec(resolvedRel);
        if (!targetMatch || !targetMatch[1] || targetMatch[1] === myContext) continue;

        const subpath = targetMatch[2] ?? "";
        if (subpath !== "" && subpath !== "index") {
          violations.push(
            `${rel} -> 타 컨텍스트(${targetMatch[1]}) 내부 경로 직접 참조 금지 '${spec}'`,
          );
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("컨텍스트 의존 방향은 비순환 DAG를 유지한다 (ontology·파운데이션 하위 컨텍스트는 상위 컨텍스트를 참조하지 않는다)", () => {
    const violations: string[] = [];

    for (const file of allFiles) {
      const rel = toPosixRel(file);
      const isOntology = rel.startsWith("modules/ontology/");
      const isFoundation =
        rel.startsWith("modules/storage/") ||
        rel.startsWith("modules/notifications/") ||
        rel.startsWith("modules/calendar/") ||
        rel.startsWith("modules/audit/");
      if (!isOntology && !isFoundation) continue;

      const content = fs.readFileSync(file, "utf8");
      for (const spec of extractImportSpecifiers(content)) {
        if (!spec.startsWith(".")) continue;
        const resolvedRel = toPosixRel(path.resolve(path.dirname(file), spec));
        if (
          resolvedRel.startsWith("modules/catalog") ||
          resolvedRel.startsWith("modules/mcp") ||
          (isFoundation &&
            (resolvedRel.startsWith("modules/assistant") ||
              resolvedRel.startsWith("modules/feed")))
        ) {
          violations.push(`${rel} -> 순환·상위 의존 위험 '${spec}'`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("domain/ 모델 파일명에 .entity.ts · .vo.ts · .dto.ts 기술 접미사를 쓰지 않는다", () => {
    const violations: string[] = [];
    for (const file of allFiles) {
      const rel = toPosixRel(file);
      if (!/^modules\/[^/]+\/domain\//.test(rel)) continue;
      if (/\.(entity|vo|dto)\.ts$/.test(rel)) {
        violations.push(`${rel} -> 도메인 파일명 기술 접미사 금지`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("Controller와 Service에 인라인 z.object 스키마를 선언하지 않고 *.requests.ts로 분리한다", () => {
    const violations: string[] = [];
    for (const file of allFiles) {
      const rel = toPosixRel(file);
      if (!rel.endsWith(".controller.ts") && !rel.endsWith(".service.ts")) continue;
      const content = fs.readFileSync(file, "utf8");
      if (/\bz\.object\s*\(/.test(content)) {
        violations.push(`${rel} -> 인라인 z.object() 금지 (*.requests.ts로 분리하세요)`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("같은 컨텍스트 내 Service 간 직접 참조를 금지한다", () => {
    const violations: string[] = [];
    for (const file of allFiles) {
      const rel = toPosixRel(file);
      if (!rel.endsWith(".service.ts")) continue;
      const content = fs.readFileSync(file, "utf8");
      for (const spec of extractImportSpecifiers(content)) {
        if (!spec.startsWith(".")) continue;
        if (spec.endsWith(".service")) {
          violations.push(`${rel} -> Service 간 직접 의존 금지 '${spec}'`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("modules/의 클래스 파일(*.requests.ts 제외)은 1파일 1클래스이며 상단 값·함수·타입 선언을 두지 않는다", () => {
    const violations: string[] = [];
    for (const file of allFiles) {
      const rel = toPosixRel(file);
      if (!rel.startsWith("modules/") || rel.endsWith(".requests.ts")) continue;

      const content = fs.readFileSync(file, "utf8");
      const sf = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
      const classes = sf.statements.filter((stmt) => ts.isClassDeclaration(stmt));
      if (classes.length === 0) continue;

      if (classes.length > 1) {
        violations.push(`${rel} -> 1파일에 클래스 ${classes.length}개 선언 금지`);
      }

      const classStart = classes[0]!.getStart(sf);
      for (const stmt of sf.statements) {
        if (ts.isImportDeclaration(stmt) || ts.isClassDeclaration(stmt)) continue;
        const line = sf.getLineAndCharacterOfPosition(stmt.getStart(sf)).line + 1;
        if (ts.isVariableStatement(stmt) || ts.isFunctionDeclaration(stmt)) {
          violations.push(
            `${rel}:L${line} -> 클래스 파일 내 바깥 변수·함수 금지 (static 멤버 또는 별도 모듈로 분리)`,
          );
        } else if (stmt.getStart(sf) < classStart) {
          violations.push(
            `${rel}:L${line} -> 보조 type/interface는 클래스 아래 또는 별도 파일에 배치하세요`,
          );
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("domain/ 애그리거트 클래스는 EntityData<T> 기반 제어된 가변 모델(readonly 필드)을 따른다", () => {
    const violations: string[] = [];

    for (const file of allFiles) {
      const rel = toPosixRel(file);
      if (!/^modules\/[^/]+\/domain\//.test(rel)) continue;
      if (/\.(policy|parser|port|repository|fetcher|hasher|storage)\.ts$/.test(rel)) continue;

      const content = fs.readFileSync(file, "utf8");
      const sf = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
      const classes = sf.statements.filter((stmt) => ts.isClassDeclaration(stmt));
      if (classes.length === 0) continue;

      if (!content.includes("EntityData<")) {
        violations.push(`${rel} -> EntityData<T> 패턴 누락`);
      }

      for (const cls of classes) {
        for (const member of cls.members) {
          if (!ts.isPropertyDeclaration(member)) continue;
          const mods = member.modifiers ?? [];
          const isStatic = mods.some((m) => m.kind === ts.SyntaxKind.StaticKeyword);
          const isReadonly = mods.some((m) => m.kind === ts.SyntaxKind.ReadonlyKeyword);
          if (!isStatic && !isReadonly) {
            const name = member.name.getText(sf);
            violations.push(`${rel} -> 도메인 인스턴스 필드 '${name}'에 readonly 누락`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("infrastructure/drizzle-*.(repository|query).ts는 DRIZZLE_DB_TOKEN 대신 TX_MANAGER_TOKEN을 주입한다", () => {
    const violations: string[] = [];

    for (const file of allFiles) {
      const rel = toPosixRel(file);
      if (!/^modules\/[^/]+\/infrastructure\/drizzle-.*\.(repository|query)\.ts$/.test(rel)) {
        continue;
      }
      const content = fs.readFileSync(file, "utf8");
      if (content.includes("DRIZZLE_DB_TOKEN")) {
        violations.push(`${rel} -> DRIZZLE_DB_TOKEN 직접 주입 금지 (TX_MANAGER_TOKEN 사용)`);
      }
      if (!content.includes("TX_MANAGER_TOKEN")) {
        violations.push(`${rel} -> TX_MANAGER_TOKEN 주입 누락`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("domain/과 *.service.ts는 시스템 시계(new Date()/Date.now())를 직접 호출하지 않고 Clock을 주입받는다", () => {
    const violations: string[] = [];

    for (const file of allFiles) {
      const rel = toPosixRel(file);
      const isDomain = /^modules\/[^/]+\/domain\//.test(rel);
      const isService = /^modules\/[^/]+\/application\/.*\.service\.ts$/.test(rel);
      if (!isDomain && !isService) continue;

      const content = fs.readFileSync(file, "utf8");
      const sf = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);

      const visit = (node: ts.Node) => {
        if (
          ts.isNewExpression(node) &&
          ts.isIdentifier(node.expression) &&
          node.expression.text === "Date" &&
          (!node.arguments || node.arguments.length === 0)
        ) {
          const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
          violations.push(`${rel}:L${line} -> new Date() 직접 호출 금지 (Clock 주입 사용)`);
        } else if (
          ts.isCallExpression(node) &&
          ts.isPropertyAccessExpression(node.expression) &&
          ts.isIdentifier(node.expression.expression) &&
          node.expression.expression.text === "Date" &&
          node.expression.name.text === "now"
        ) {
          const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
          violations.push(`${rel}:L${line} -> Date.now() 직접 호출 금지 (Clock 주입 사용)`);
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }

    expect(violations).toEqual([]);
  });

  it("schema.ts의 모든 pgTable 정의는 export const schema 객체에 포함된다", () => {
    const schemaPath = path.join(SRC_ROOT, "shared", "persistence", "schema.ts");
    const content = fs.readFileSync(schemaPath, "utf8");
    const tableDefs = Array.from(content.matchAll(/export const (\w+)\s*=\s*pgTable\(/g)).map(
      (match) => match[1]!,
    );
    const schemaObjMatch = content.match(/export const schema = \{([\s\S]*?)\};/);
    expect(schemaObjMatch).toBeTruthy();
    const exportedNames = new Set(
      Array.from(schemaObjMatch![1]!.matchAll(/\b(\w+)\b/g)).map((match) => match[1]!),
    );
    const missing = tableDefs.filter((name) => !exportedNames.has(name));
    expect(missing).toEqual([]);
  });
});
