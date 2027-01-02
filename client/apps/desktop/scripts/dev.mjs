import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

const rootDir = path.resolve(import.meta.dirname, "..");
const build = spawnSync(process.execPath, [path.join(rootDir, "scripts/build.mjs")], {
  stdio: "inherit",
});
if (build.status !== 0) {
  process.exit(build.status ?? 1);
}

const isWin = process.platform === "win32";
const electronBin = path.join(rootDir, "node_modules", ".bin", isWin ? "electron.cmd" : "electron");

const child = spawn(electronBin, [rootDir], {
  stdio: "inherit",
  shell: isWin,
  env: {
    ...process.env,
    FELLOW_DEV_SERVER_URL:
    process.env.FELLOW_DEV_SERVER_URL ??
    process.env.COWORK_DEV_SERVER_URL ??
    process.env.COOP_DEV_SERVER_URL ??
    "http://127.0.0.1:5173",
  },
});

child.on("exit", (code) => {
  process.exit(code ?? 0);
});
