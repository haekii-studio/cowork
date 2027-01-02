import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import {
  registerSpaStaticAssets,
  resolveStaticCacheControl,
} from "../src/shared/web/spa-fallback";

const tempDirs: string[] = [];

function createTempDist(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fellow-spa-cache-"));
  tempDirs.push(dir);
  fs.mkdirSync(path.join(dir, "assets"), { recursive: true });
  fs.mkdirSync(path.join(dir, "brand"), { recursive: true });
  fs.writeFileSync(path.join(dir, "index.html"), "<!doctype html><title>test</title>");
  fs.writeFileSync(path.join(dir, "sw.js"), "/* sw */");
  fs.writeFileSync(path.join(dir, "registerSW.js"), "/* reg */");
  fs.writeFileSync(path.join(dir, "workbox-835c8c05.js"), "/* wb */");
  fs.writeFileSync(path.join(dir, "assets", "index-abc123.js"), "/* bundle */");
  fs.writeFileSync(path.join(dir, "brand", "default-logo.svg"), "<svg/>");
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("resolveStaticCacheControl", () => {
  it("SW · 등록 스크립트 · 엔트리 HTML · workbox 런타임은 no-store로 지정한다", () => {
    const root = path.resolve("/app/web/dist");
    for (const rel of ["sw.js", "registerSW.js", "index.html", "workbox-835c8c05.js"]) {
      expect(resolveStaticCacheControl(root, path.join(root, rel))).toBe(
        "no-cache, no-store, must-revalidate",
      );
    }
  });

  it("해시 번들(assets/*)은 장기 immutable 캐시로, 일반 정적 파일은 no-cache로 지정한다", () => {
    const root = path.resolve("/app/web/dist");
    expect(resolveStaticCacheControl(root, path.join(root, "assets", "index-JnAbv7D5.js"))).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(resolveStaticCacheControl(root, path.join(root, "brand", "default-logo.svg"))).toBe(
      "no-cache",
    );
  });
});

describe("registerSpaStaticAssets Cache-Control 응답 헤더", () => {
  it("실제 Fastify 정적 파일 서빙 시 경로별 Cache-Control 헤더를 내려준다", async () => {
    const dist = createTempDist();
    const fastify = Fastify();
    const indexPath = await registerSpaStaticAssets(fastify, dist);
    expect(indexPath).toBe(path.join(dist, "index.html"));

    try {
      const cases: Array<[string, string]> = [
        ["/sw.js", "no-cache, no-store, must-revalidate"],
        ["/registerSW.js", "no-cache, no-store, must-revalidate"],
        ["/workbox-835c8c05.js", "no-cache, no-store, must-revalidate"],
        ["/assets/index-abc123.js", "public, max-age=31536000, immutable"],
        ["/brand/default-logo.svg", "no-cache"],
      ];

      for (const [url, expected] of cases) {
        const res = await fastify.inject({ method: "GET", url });
        expect(res.statusCode).toBe(200);
        expect(res.headers["cache-control"]).toBe(expected);
      }
    } finally {
      await fastify.close();
    }
  });
});
