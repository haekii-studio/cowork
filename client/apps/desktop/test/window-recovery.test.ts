import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  WindowRecoveryGuard,
  appendDesktopDiagnosticLog,
  buildRecoveryPageDataUrl,
} from "../src/main/window-recovery.js";

test("WindowRecoveryGuard: 시간 창 내 3회까지 재로드를 허용하고 4회째 차단한다", () => {
  let now = 1_000;
  const guard = new WindowRecoveryGuard({ maxAttempts: 3, windowMs: 30_000, nowFn: () => now });

  assert.deepEqual(guard.recordFailure(), { shouldReload: true, attemptCount: 1 });
  now += 5_000;
  assert.deepEqual(guard.recordFailure(), { shouldReload: true, attemptCount: 2 });
  now += 5_000;
  assert.deepEqual(guard.recordFailure(), { shouldReload: true, attemptCount: 3 });
  now += 5_000;
  assert.deepEqual(guard.recordFailure(), { shouldReload: false, attemptCount: 4 });
});

test("WindowRecoveryGuard: 시간 창 경과 또는 reset() 이후 카운터가 초기화된다", () => {
  let now = 1_000;
  const guard = new WindowRecoveryGuard({ maxAttempts: 2, windowMs: 10_000, nowFn: () => now });

  assert.deepEqual(guard.recordFailure(), { shouldReload: true, attemptCount: 1 });
  assert.deepEqual(guard.recordFailure(), { shouldReload: true, attemptCount: 2 });
  assert.deepEqual(guard.recordFailure(), { shouldReload: false, attemptCount: 3 });

  now += 11_000;
  assert.deepEqual(guard.recordFailure(), { shouldReload: true, attemptCount: 1 });

  guard.reset();
  assert.deepEqual(guard.recordFailure(), { shouldReload: true, attemptCount: 1 });
});

test("appendDesktopDiagnosticLog: logs/desktop-renderer.log에 유효한 JSONL을 기록한다", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fellow-recovery-log-"));
  try {
    appendDesktopDiagnosticLog(tmpDir, "render-process-gone", {
      reason: "crashed",
      exitCode: 134,
    });
    const logPath = path.join(tmpDir, "logs", "desktop-renderer.log");
    assert.equal(fs.existsSync(logPath), true);
    const lines = fs.readFileSync(logPath, "utf8").trim().split("\n");
    assert.equal(lines.length, 1);
    const parsed = JSON.parse(lines[0]!) as Record<string, unknown>;
    assert.equal(parsed.event, "render-process-gone");
    assert.equal(parsed.reason, "crashed");
    assert.equal(parsed.exitCode, 134);
    assert.equal(typeof parsed.ts, "string");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("buildRecoveryPageDataUrl: data HTML에 origin URL과 이스케이프된 한국어 안내를 담는다", () => {
  const url = buildRecoveryPageDataUrl("fellow://app/", "crashed<script>", "light");
  assert.equal(url.startsWith("data:text/html;charset=utf-8,"), true);
  const decoded = decodeURIComponent(url.slice("data:text/html;charset=utf-8,".length));
  assert.equal(decoded.includes("화면이 반복해서 중단되었어요"), true);
  assert.equal(decoded.includes('href="fellow://app/"'), true);
  assert.equal(decoded.includes("crashed&lt;script&gt;"), true);
  assert.equal(decoded.includes("crashed<script>"), false);
});
