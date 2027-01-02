import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  AppUpdaterService,
  resolveElectronAutoUpdater,
  sanitizeReleaseNotesHtml,
  type AutoUpdaterInfoLike,
  type AutoUpdaterProgressLike,
  type ElectronAutoUpdaterAdapter,
} from "../src/main/updater/app-updater.js";
import { UpdaterSettingsStore } from "../src/main/updater/updater-settings-store.js";

function createFakeAdapter() {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  let quitAndInstallCalls = 0;

  const adapter: ElectronAutoUpdaterAdapter = {
    autoDownload: true,
    allowPrerelease: false,
    autoInstallOnAppQuit: true,
    on(event, listener) {
      const list = listeners.get(event) ?? [];
      list.push(listener as (...args: unknown[]) => void);
      listeners.set(event, list);
    },
    async checkForUpdates() {
      emit("checking-for-update");
    },
    async downloadUpdate() {
      emit("download-progress", {
        percent: 55.4,
        transferred: 554,
        total: 1000,
        bytesPerSecond: 100,
      } satisfies AutoUpdaterProgressLike);
      emit("update-downloaded", {
        version: "0.4.0",
        releaseNotes: "성능 개선",
      } satisfies AutoUpdaterInfoLike);
    },
    quitAndInstall() {
      quitAndInstallCalls += 1;
    },
  };

  function emit(event: string, ...args: unknown[]) {
    for (const fn of listeners.get(event) ?? []) {
      fn(...args);
    }
  }

  return {
    adapter,
    emit,
    getQuitAndInstallCalls: () => quitAndInstallCalls,
  };
}

test("AppUpdaterService: 패키징 어댑터 상태 전이 및 재시작 설치 전 정리 콜백 호출", async () => {
  const fake = createFakeAdapter();
  const events: string[] = [];
  let cleanupCalled = 0;

  const service = new AppUpdaterService({
    currentVersion: "0.3.0-rc.1",
    isPackaged: true,
    getSettings: () => ({
      autoCheck: true,
      autoDownload: false,
      channel: "stable",
      autoUpdateProviders: false,
    }),
    onStateChange: (state) => events.push(state.status),
    beforeQuitAndInstall: () => {
      cleanupCalled += 1;
    },
    adapter: fake.adapter,
  });

  await service.checkForUpdates();
  fake.emit("update-available", {
    version: "0.4.0",
    releaseNotes: "새 기능 추가",
  } satisfies AutoUpdaterInfoLike);
  assert.equal(service.getState().status, "available");
  assert.equal(service.getState().availableVersion, "0.4.0");
  assert.equal(service.getState().canAutoInstall, true);

  await service.downloadUpdate();
  assert.equal(service.getState().status, "downloaded");
  assert.equal(service.getState().downloadPercent, 100);

  await service.installUpdate();
  assert.equal(cleanupCalled, 1);
  assert.equal(fake.getQuitAndInstallCalls(), 1);
  assert.ok(events.includes("checking"));
  assert.ok(events.includes("available"));
  assert.ok(events.includes("downloading"));
  assert.ok(events.includes("downloaded"));
});

test("AppUpdaterService: 개발 실행 모드 GitHub Releases API stable/prerelease 비교", async () => {
  const mockFetch = (async () =>
    new Response(
      JSON.stringify([
        { tag_name: "v0.3.0", prerelease: false, draft: false, body: "안정판" },
        { tag_name: "v0.3.1-rc.1", prerelease: true, draft: false, body: "프리릴리스" },
        { tag_name: "v0.9.0", prerelease: false, draft: true, body: "드래프트 무시" },
      ]),
      { status: 200, headers: { "content-type": "application/json" } },
    )) as unknown as typeof fetch;

  let channel: "stable" | "prerelease" = "stable";
  const service = new AppUpdaterService({
    currentVersion: "0.3.0-rc.1",
    isPackaged: false,
    getSettings: () => ({
      autoCheck: true,
      autoDownload: true,
      channel,
      autoUpdateProviders: false,
    }),
    onStateChange: () => undefined,
    fetchFn: mockFetch,
  });

  // 0.3.0-rc.1 < 0.3.0 (stable)
  const stableState = await service.checkForUpdates();
  assert.equal(stableState.status, "available");
  assert.equal(stableState.availableVersion, "0.3.0");
  assert.equal(stableState.canAutoInstall, false);

  // 0.3.0-rc.1 < 0.3.1-rc.1 (prerelease)
  channel = "prerelease";
  const preState = await service.checkForUpdates();
  assert.equal(preState.status, "available");
  assert.equal(preState.availableVersion, "0.3.1-rc.1");
});

test("AppUpdaterService: 개발 실행 모드 404/네트워크 오류를 안전하게 처리", async () => {
  const notFoundService = new AppUpdaterService({
    currentVersion: "0.3.0-rc.1",
    isPackaged: false,
    getSettings: () => ({
      autoCheck: true,
      autoDownload: true,
      channel: "stable",
      autoUpdateProviders: false,
    }),
    onStateChange: () => undefined,
    fetchFn: (async () => new Response("Not Found", { status: 404 })) as unknown as typeof fetch,
  });

  const res404 = await notFoundService.checkForUpdates();
  assert.equal(res404.status, "unsupported");
  assert.equal(res404.canAutoInstall, false);

  const errService = new AppUpdaterService({
    currentVersion: "0.3.0-rc.1",
    isPackaged: false,
    getSettings: () => ({
      autoCheck: true,
      autoDownload: true,
      channel: "stable",
      autoUpdateProviders: false,
    }),
    onStateChange: () => undefined,
    fetchFn: (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch,
  });

  const resErr = await errService.checkForUpdates();
  assert.equal(resErr.status, "error");
  assert.match(resErr.errorMessage ?? "", /network down/);
});

test("UpdaterSettingsStore: 기본 채널 추론 및 원자적 저장/복원", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fellow-updater-settings-"));
  try {
    const store1 = new UpdaterSettingsStore(tmpDir, "0.3.0-rc.1");
    assert.equal(store1.getSnapshot().channel, "prerelease");
    assert.equal(store1.getSnapshot().autoCheck, true);

    store1.update({ channel: "stable", autoUpdateProviders: true });

    const store2 = new UpdaterSettingsStore(tmpDir, "0.3.0-rc.1");
    assert.equal(store2.getSnapshot().channel, "stable");
    assert.equal(store2.getSnapshot().autoUpdateProviders, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("AppUpdaterService: -rc.N + prerelease 채널에서 더 높은 정식판이 최신이면 stable 피드로 졸업", async () => {
  const fake = createFakeAdapter();
  const mockFetch = (async (url: string | URL) => {
    const target = String(url);
    if (target.endsWith("/releases/latest")) {
      return new Response(JSON.stringify({ tag_name: "v0.3.0" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(
      `<feed><entry><link href="https://github.com/haekii-studio/fellow/releases/tag/v0.3.0"/></entry><entry><link href="https://github.com/haekii-studio/fellow/releases/tag/v0.3.0-rc.5"/></entry></feed>`,
      { status: 200, headers: { "content-type": "application/atom+xml" } },
    );
  }) as unknown as typeof fetch;

  const service = new AppUpdaterService({
    currentVersion: "0.3.0-rc.5",
    isPackaged: true,
    getSettings: () => ({
      autoCheck: true,
      autoDownload: true,
      channel: "prerelease",
      autoUpdateProviders: false,
    }),
    onStateChange: () => undefined,
    adapter: fake.adapter,
    fetchFn: mockFetch,
  });

  await service.checkForUpdates();
  assert.equal(fake.adapter.allowPrerelease, false);
});

test("AppUpdaterService: -rc.N + prerelease 채널에서 더 높은 RC가 있으면 allowPrerelease 유지", async () => {
  const fake = createFakeAdapter();
  const mockFetch = (async (url: string | URL) => {
    const target = String(url);
    if (target.endsWith("/releases/latest")) {
      return new Response(JSON.stringify({ tag_name: "v0.3.0" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(
      `<feed><entry><link href="https://github.com/haekii-studio/fellow/releases/tag/v0.3.1-rc.1"/></entry><entry><link href="https://github.com/haekii-studio/fellow/releases/tag/v0.3.0"/></entry></feed>`,
      { status: 200, headers: { "content-type": "application/atom+xml" } },
    );
  }) as unknown as typeof fetch;

  const service = new AppUpdaterService({
    currentVersion: "0.3.0-rc.5",
    isPackaged: true,
    getSettings: () => ({
      autoCheck: true,
      autoDownload: true,
      channel: "prerelease",
      autoUpdateProviders: false,
    }),
    onStateChange: () => undefined,
    adapter: fake.adapter,
    fetchFn: mockFetch,
  });

  await service.checkForUpdates();
  assert.equal(fake.adapter.allowPrerelease, true);
});

test("sanitizeReleaseNotesHtml: GitHub releases.atom HTML 태그·엔티티를 평문으로 정제", () => {
  const html = `<h2>What&#39;s Changed</h2><ul><li>fix: 업데이트 버그 수정 by <a href="https://github.com/x">@user</a></li></ul><p><strong>Full Changelog</strong>: v0.3.0...v0.3.1</p>`;
  const cleaned = sanitizeReleaseNotesHtml(html);
  assert.equal(cleaned.includes("<h2>"), false);
  assert.equal(cleaned.includes("<li>"), false);
  assert.match(cleaned, /What's Changed/);
  assert.match(cleaned, /- fix: 업데이트 버그 수정 by @user/);
  assert.match(cleaned, /Full Changelog: v0\.3\.0\.\.\.v0\.3\.1/);
});

test("resolveElectronAutoUpdater: ESM named export와 CJS default interop 모두 해석", () => {
  const fake = createFakeAdapter();

  assert.equal(resolveElectronAutoUpdater({ autoUpdater: fake.adapter }), fake.adapter);
  assert.equal(
    resolveElectronAutoUpdater({ default: { autoUpdater: fake.adapter } }),
    fake.adapter,
  );
  assert.equal(resolveElectronAutoUpdater({ default: {} }), null);
  assert.equal(resolveElectronAutoUpdater(null), null);
  assert.equal(resolveElectronAutoUpdater({ autoUpdater: { on: () => undefined } }), null);
});
