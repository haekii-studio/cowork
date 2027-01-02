import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  DesktopUpdaterSettingsSchema,
  type DesktopUpdaterSettings,
  type UpdaterUpdateSettingsRequest,
} from "@fellow/desktop-contract";

export function createDefaultUpdaterSettings(appVersion: string): DesktopUpdaterSettings {
  return {
    autoCheck: true,
    autoDownload: true,
    channel: appVersion.includes("-") ? "prerelease" : "stable",
    autoUpdateProviders: false,
  };
}

function atomicWriteJson(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(value, null, 2), { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tempPath, filePath);
}

/**
 * 데스크톱 앱 · 로컬 프로바이더 자동 업데이트 정책을 `userData/updater-settings.json`에 원자적으로 저장합니다.
 */
export class UpdaterSettingsStore {
  private readonly filePath: string;
  private readonly defaults: DesktopUpdaterSettings;
  private cached: DesktopUpdaterSettings | null = null;

  constructor(userDataDir: string, appVersion: string) {
    this.filePath = path.join(userDataDir, "updater-settings.json");
    this.defaults = createDefaultUpdaterSettings(appVersion);
  }

  getSnapshot(): DesktopUpdaterSettings {
    if (this.cached) return this.cached;
    if (!fs.existsSync(this.filePath)) {
      this.cached = { ...this.defaults };
      return this.cached;
    }
    try {
      const raw = fs.readFileSync(this.filePath, "utf8");
      const parsed = DesktopUpdaterSettingsSchema.partial().parse(JSON.parse(raw));
      this.cached = {
        ...this.defaults,
        ...parsed,
      };
      return this.cached;
    } catch {
      this.cached = { ...this.defaults };
      return this.cached;
    }
  }

  update(patch: UpdaterUpdateSettingsRequest): DesktopUpdaterSettings {
    const next = DesktopUpdaterSettingsSchema.parse({
      ...this.getSnapshot(),
      ...patch,
    });
    atomicWriteJson(this.filePath, next);
    this.cached = next;
    return next;
  }
}
