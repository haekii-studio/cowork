import fs from "node:fs";
import path from "node:path";

const preloadPath = path.resolve(import.meta.dirname, "../dist/preload.cjs");
if (!fs.existsSync(preloadPath)) {
  console.error("[verify-preload] dist/preload.cjs 파일이 없습니다.");
  process.exit(1);
}

const code = fs.readFileSync(preloadPath, "utf8");

// sandbox: true preload는 동적 import()와 electron 외 외부 require()를 허용하지 않습니다.
if (/\bimport\s*\(/.test(code)) {
  console.error("[verify-preload] 동적 import() 호출이 감지되었습니다.");
  process.exit(1);
}

const requireMatches = [...code.matchAll(/\brequire\s*\(\s*["']([^"']+)["']\s*\)/g)];
const disallowed = requireMatches.map((m) => m[1]).filter((spec) => spec !== "electron");
if (disallowed.length > 0) {
  console.error(`[verify-preload] 허용되지 않은 require() 대상: ${disallowed.join(", ")}`);
  process.exit(1);
}

console.log(
  `[verify-preload] 통과: electron 외 require 0건, 동적 import() 0건 (${Math.round(code.length / 1024)}KB)`,
);
