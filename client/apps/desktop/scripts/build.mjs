import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import esbuild from "esbuild";

const rootDir = path.resolve(import.meta.dirname, "..");
const outDir = path.join(rootDir, "dist");

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(rootDir, "src/main/main.ts")],
  outfile: path.join(outDir, "main.cjs"),
  bundle: true,
  platform: "node",
  target: "node24",
  format: "cjs",
  external: ["electron", "electron-updater", "@anthropic-ai/claude-agent-sdk"],
  sourcemap: true,
  logLevel: "info",
});

await esbuild.build({
  entryPoints: [path.join(rootDir, "src/preload/preload.ts")],
  outfile: path.join(outDir, "preload.cjs"),
  bundle: true,
  platform: "node",
  target: "node24",
  format: "cjs",
  external: ["electron"],
  sourcemap: false,
  logLevel: "info",
});

const verify = spawnSync(
  process.execPath,
  [path.join(rootDir, "scripts/verify-preload-bundle.mjs")],
  { stdio: "inherit" },
);
if (verify.status !== 0) {
  process.exit(verify.status ?? 1);
}
