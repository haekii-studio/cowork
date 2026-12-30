import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import esbuild from "esbuild";

const rootDir = path.resolve(import.meta.dirname, "..");
const testDir = path.join(rootDir, "test");
const outDir = path.join(rootDir, "dist-test");

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const testFiles = fs
  .readdirSync(testDir)
  .filter((name) => name.endsWith(".test.ts"))
  .map((name) => path.join(testDir, name));

const builtFiles = [];
for (const entry of testFiles) {
  const outFile = path.join(outDir, path.basename(entry).replace(/\.ts$/, ".cjs"));
  await esbuild.build({
    entryPoints: [entry],
    outfile: outFile,
    bundle: true,
    platform: "node",
    target: "node24",
    format: "cjs",
    external: ["electron-updater", "@anthropic-ai/claude-agent-sdk"],
    plugins: [
      {
        name: "electron-test-stub",
        setup(build) {
          build.onResolve({ filter: /^electron$/ }, () => ({
            path: "electron",
            namespace: "electron-stub",
          }));
          build.onLoad({ filter: /.*/, namespace: "electron-stub" }, () => ({
            contents:
              "export const safeStorage = undefined; export const app = undefined; export const Notification = undefined; export const Menu = undefined; export const Tray = undefined; export const nativeImage = undefined; export default {};",
            loader: "js",
          }));
        },
      },
    ],
    logLevel: "warning",
  });
  builtFiles.push(outFile);
}

const result = spawnSync(process.execPath, ["--test", ...builtFiles], {
  stdio: "inherit",
});

fs.rmSync(outDir, { recursive: true, force: true });
process.exit(result.status ?? 1);
