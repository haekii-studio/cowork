import type {
  AppUpdateState,
  DesktopUpdaterSettings,
} from "@fellow/desktop-contract";
import { compareSemver } from "../providers/drivers/driver-types.js";

const GITHUB_OWNER = "haekii-studio";
const GITHUB_REPO = "fellow";
const GITHUB_RELEASES_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases?per_page=15`;
const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;
const GITHUB_RELEASES_LATEST_URL = `${GITHUB_RELEASES_URL}/latest`;
const GITHUB_RELEASES_ATOM_URL = `${GITHUB_RELEASES_URL}.atom`;
const REQUEST_TIMEOUT_MS = 8_000;

export const DEV_UNSUPPORTED_REASON =
  "개발 실행 모드에서는 릴리스 확인만 지원해요. 패키징된 설치판에서 자동 다운로드와 재시작 설치가 동작합니다.";

export interface AutoUpdaterInfoLike {
  version: string;
  releaseDate?: string | null;
  releaseNotes?: string | Array<{ note?: string | null }> | null;
}

export interface AutoUpdaterProgressLike {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

export interface ElectronAutoUpdaterAdapter {
  autoDownload: boolean;
  allowPrerelease: boolean;
  autoInstallOnAppQuit: boolean;
  on(event: "checking-for-update", listener: () => void): void;
  on(event: "update-available", listener: (info: AutoUpdaterInfoLike) => void): void;
  on(event: "update-not-available", listener: (info: AutoUpdaterInfoLike) => void): void;
  on(event: "download-progress", listener: (progress: AutoUpdaterProgressLike) => void): void;
  on(event: "update-downloaded", listener: (info: AutoUpdaterInfoLike) => void): void;
  on(event: "error", listener: (err: Error) => void): void;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

interface GitHubReleaseRecord {
  tag_name?: string;
  prerelease?: boolean;
  draft?: boolean;
  body?: string | null;
  html_url?: string | null;
  published_at?: string | null;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number.parseInt(code, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/&amp;/g, "&");
}

/**
 * GitHub releases.atom 피드의 HTML 릴리스 노트를 읽기 좋은 평문으로 정제합니다.
 * 일반 텍스트/Markdown은 그대로 보존하고 HTML 태그와 엔티티만 정리합니다.
 */
export function sanitizeReleaseNotesHtml(raw: string): string {
  const looksLikeHtml = /<(?:h[1-6]|ul|ol|li|p|br|div|a|strong|em|code|pre|tt|span)\b/i.test(raw)
    || /&(?:lt|gt|quot|amp|#39);/i.test(raw);
  if (!looksLikeHtml) {
    return raw.trim();
  }
  const withStructure = raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/h[1-6]>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<\/li>/gi, "\n")
    .replace(/<\/(?:ul|ol|div|pre)>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  return decodeHtmlEntities(withStructure)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function normalizeReleaseNotes(
  notes: AutoUpdaterInfoLike["releaseNotes"],
): string | null {
  if (!notes) return null;
  if (typeof notes === "string") {
    const cleaned = sanitizeReleaseNotesHtml(notes);
    return cleaned ? cleaned.slice(0, 4000) : null;
  }
  if (Array.isArray(notes)) {
    const joined = notes
      .map((entry) => (entry.note ? sanitizeReleaseNotesHtml(entry.note) : ""))
      .filter(Boolean)
      .join("\n\n");
    return joined ? joined.slice(0, 4000) : null;
  }
  return null;
}

function extractAtomReleaseTags(atomXml: string): string[] {
  const tags: string[] = [];
  const regex = /\/releases\/tag\/(v?[^"'<>\s/]+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(atomXml)) !== null) {
    const tag = match[1];
    if (tag && !tags.includes(tag)) {
      tags.push(tag);
    }
  }
  return tags;
}

function stripLeadingV(tag: string): string {
  return tag.trim().replace(/^v/i, "");
}

export interface AppUpdaterServiceOptions {
  currentVersion: string;
  isPackaged: boolean;
  getSettings: () => DesktopUpdaterSettings;
  onStateChange: (state: AppUpdateState) => void;
  beforeQuitAndInstall?: () => Promise<void> | void;
  adapter?: ElectronAutoUpdaterAdapter;
  fetchFn?: typeof fetch;
}

/**
 * Fellow 데스크톱 앱 자체 업데이트 서비스.
 * - 패키징된 설치판: `electron-updater`로 GitHub Releases 기반 자동 다운로드·재시작 설치를 수행합니다.
 * - 개발/미패키징 실행: GitHub Releases API로 최신 버전 확인 및 비교만 수행하고 설치판 안내를 제공합니다.
 */
export function resolveElectronAutoUpdater(
  mod: unknown,
): ElectronAutoUpdaterAdapter | null {
  if (!mod || typeof mod !== "object") return null;
  const record = mod as {
    autoUpdater?: unknown;
    default?: { autoUpdater?: unknown } | null;
  };
  const candidate = record.autoUpdater ?? record.default?.autoUpdater;
  if (!candidate || typeof candidate !== "object") return null;
  const updater = candidate as Partial<ElectronAutoUpdaterAdapter>;
  if (
    typeof updater.checkForUpdates !== "function" ||
    typeof updater.on !== "function"
  ) {
    return null;
  }
  return candidate as ElectronAutoUpdaterAdapter;
}

export class AppUpdaterService {
  private readonly currentVersion: string;
  private readonly isPackaged: boolean;
  private readonly getSettings: () => DesktopUpdaterSettings;
  private readonly onStateChange: (state: AppUpdateState) => void;
  private readonly beforeQuitAndInstall?: () => Promise<void> | void;
  private readonly fetchFn: typeof fetch;
  private adapter: ElectronAutoUpdaterAdapter | null;
  private adapterInitialized = false;
  private checkInFlight: Promise<AppUpdateState> | null = null;
  private state: AppUpdateState;

  constructor(options: AppUpdaterServiceOptions) {
    this.currentVersion = options.currentVersion;
    this.isPackaged = options.isPackaged;
    this.getSettings = options.getSettings;
    this.onStateChange = options.onStateChange;
    this.beforeQuitAndInstall = options.beforeQuitAndInstall;
    this.fetchFn = options.fetchFn ?? fetch;
    this.adapter = options.adapter ?? null;

    this.state = {
      status: options.isPackaged ? "idle" : "unsupported",
      currentVersion: options.currentVersion,
      availableVersion: null,
      releaseNotes: null,
      releaseUrl: null,
      publishedAt: null,
      downloadPercent: null,
      transferredBytes: null,
      totalBytes: null,
      bytesPerSecond: null,
      canAutoInstall: options.isPackaged,
      unsupportedReason: options.isPackaged ? null : DEV_UNSUPPORTED_REASON,
      checkedAt: null,
      errorMessage: null,
    };

    if (this.adapter) {
      this.bindAdapter(this.adapter);
    }
  }

  getState(): AppUpdateState {
    return this.state;
  }

  applySettings(settings: DesktopUpdaterSettings): void {
    if (!this.adapter) return;
    this.adapter.autoDownload = settings.autoDownload;
    this.adapter.allowPrerelease = settings.channel === "prerelease";
    this.adapter.autoInstallOnAppQuit = true;
  }

  private emit(patch: Partial<AppUpdateState>): AppUpdateState {
    this.state = { ...this.state, ...patch };
    this.onStateChange(this.state);
    return this.state;
  }

  private bindAdapter(adapter: ElectronAutoUpdaterAdapter): void {
    if (this.adapterInitialized) return;
    this.applySettings(this.getSettings());

    adapter.on("checking-for-update", () => {
      this.emit({ status: "checking", errorMessage: null });
    });

    adapter.on("update-available", (info) => {
      const nextVer = stripLeadingV(info.version);
      this.emit({
        status: "available",
        availableVersion: nextVer,
        releaseNotes: normalizeReleaseNotes(info.releaseNotes),
        releaseUrl: `${GITHUB_RELEASES_URL}/tag/v${nextVer}`,
        publishedAt: info.releaseDate ?? null,
        downloadPercent: 0,
        transferredBytes: 0,
        totalBytes: null,
        bytesPerSecond: null,
        canAutoInstall: true,
        unsupportedReason: null,
        checkedAt: new Date().toISOString(),
        errorMessage: null,
      });
    });

    adapter.on("update-not-available", () => {
      this.emit({
        status: "up_to_date",
        availableVersion: null,
        releaseNotes: null,
        downloadPercent: null,
        transferredBytes: null,
        totalBytes: null,
        bytesPerSecond: null,
        checkedAt: new Date().toISOString(),
        errorMessage: null,
      });
    });

    adapter.on("download-progress", (progress) => {
      this.emit({
        status: "downloading",
        downloadPercent: Math.max(0, Math.min(100, Math.round(progress.percent))),
        transferredBytes: progress.transferred,
        totalBytes: progress.total,
        bytesPerSecond: progress.bytesPerSecond,
        errorMessage: null,
      });
    });

    adapter.on("update-downloaded", (info) => {
      const nextVer = stripLeadingV(info.version);
      this.emit({
        status: "downloaded",
        availableVersion: nextVer,
        releaseNotes: normalizeReleaseNotes(info.releaseNotes) ?? this.state.releaseNotes,
        downloadPercent: 100,
        bytesPerSecond: null,
        canAutoInstall: true,
        checkedAt: new Date().toISOString(),
        errorMessage: null,
      });
    });

    adapter.on("error", (err) => {
      this.emit({
        status: "error",
        bytesPerSecond: null,
        checkedAt: new Date().toISOString(),
        errorMessage: err.message || "데스크톱 앱 업데이트 중 오류가 발생했습니다.",
      });
    });

    this.adapterInitialized = true;
  }

  private async ensureAdapter(): Promise<ElectronAutoUpdaterAdapter> {
    if (this.adapter) {
      this.bindAdapter(this.adapter);
      return this.adapter;
    }
    const mod = await import("electron-updater");
    const updater = resolveElectronAutoUpdater(mod);
    if (!updater) {
      throw new Error(
        "electron-updater 모듈에서 autoUpdater 인터페이스를 찾지 못했습니다.",
      );
    }
    this.adapter = updater;
    this.bindAdapter(updater);
    return updater;
  }

  async checkForUpdates(): Promise<AppUpdateState> {
    if (this.checkInFlight) return this.checkInFlight;

    const task = this.isPackaged ? this.checkPackaged() : this.checkViaGitHubApi();
    this.checkInFlight = task.finally(() => {
      this.checkInFlight = null;
    });
    return this.checkInFlight;
  }

  private async checkPackaged(): Promise<AppUpdateState> {
    this.emit({ status: "checking", errorMessage: null });
    try {
      const adapter = await this.ensureAdapter();
      const settings = this.getSettings();
      this.applySettings(settings);
      // electron-updater GitHubProvider는 alpha/beta 외 -rc 프리릴리스에서 정식판 졸업을 건너뛰므로
      // 더 높은 정식판이 최신이면 1회성으로 stable 피드를 조회하도록 전환합니다.
      if (settings.channel === "prerelease" && this.currentVersion.includes("-")) {
        const graduateToStable = await this.shouldUseStableFeedForPrereleaseGraduation();
        if (graduateToStable) {
          adapter.allowPrerelease = false;
        }
      }
      await adapter.checkForUpdates();
      return this.state;
    } catch (err) {
      return this.emit({
        status: "error",
        checkedAt: new Date().toISOString(),
        errorMessage:
          err instanceof Error ? err.message : "업데이트 확인 중 오류가 발생했습니다.",
      });
    }
  }

  private async shouldUseStableFeedForPrereleaseGraduation(): Promise<boolean> {
    try {
      const [latestRes, atomRes] = await Promise.all([
        this.fetchFn(GITHUB_RELEASES_LATEST_URL, {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        }),
        this.fetchFn(GITHUB_RELEASES_ATOM_URL, {
          method: "GET",
          headers: { Accept: "application/atom+xml, application/xml, text/xml" },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        }),
      ]);
      if (!latestRes.ok) return false;
      const latestJson = (await latestRes.json()) as { tag_name?: string };
      const latestStableVer = latestJson.tag_name ? stripLeadingV(latestJson.tag_name) : "";
      if (!latestStableVer) return false;
      const cmpStable = compareSemver(latestStableVer, this.currentVersion);
      if (cmpStable === null || cmpStable <= 0) return false;

      if (!atomRes.ok) return true;
      const atomXml = await atomRes.text();
      const tags = extractAtomReleaseTags(atomXml);
      const hasNewerPrerelease = tags.some((tag) => {
        const ver = stripLeadingV(tag);
        if (!ver.includes("-")) return false;
        const cmp = compareSemver(ver, latestStableVer);
        return cmp !== null && cmp > 0;
      });
      return !hasNewerPrerelease;
    } catch {
      return false;
    }
  }

  private async checkViaGitHubApi(): Promise<AppUpdateState> {
    const settings = this.getSettings();
    this.emit({
      status: "checking",
      canAutoInstall: false,
      unsupportedReason: DEV_UNSUPPORTED_REASON,
      errorMessage: null,
    });

    try {
      const response = await this.fetchFn(GITHUB_RELEASES_API, {
        method: "GET",
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": `Fellow Desktop/${this.currentVersion}`,
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (response.status === 404) {
        return this.emit({
          status: "unsupported",
          availableVersion: null,
          releaseUrl: GITHUB_RELEASES_URL,
          canAutoInstall: false,
          unsupportedReason:
            "공개 GitHub 릴리스가 아직 없거나 비공개 저장소입니다. 개발 모드에서는 수동 업데이트를 이용해 주세요.",
          checkedAt: new Date().toISOString(),
          errorMessage: null,
        });
      }

      if (!response.ok) {
        return this.emit({
          status: "error",
          canAutoInstall: false,
          checkedAt: new Date().toISOString(),
          errorMessage: `GitHub 릴리스 정보를 가져오지 못했습니다 (HTTP ${response.status}).`,
        });
      }

      const releases = (await response.json()) as GitHubReleaseRecord[];
      const candidates = Array.isArray(releases)
        ? releases.filter((rel) => {
            if (!rel || rel.draft || !rel.tag_name) return false;
            if (settings.channel === "stable" && rel.prerelease) return false;
            return true;
          })
        : [];

      let latest: { version: string; release: GitHubReleaseRecord } | null = null;
      for (const rel of candidates) {
        const ver = stripLeadingV(rel.tag_name!);
        if (compareSemver(ver, "0.0.0") === null) continue;
        if (!latest || (compareSemver(ver, latest.version) ?? -1) > 0) {
          latest = { version: ver, release: rel };
        }
      }

      if (!latest) {
        return this.emit({
          status: "up_to_date",
          availableVersion: null,
          releaseNotes: null,
          releaseUrl: GITHUB_RELEASES_URL,
          publishedAt: null,
          canAutoInstall: false,
          unsupportedReason: DEV_UNSUPPORTED_REASON,
          checkedAt: new Date().toISOString(),
          errorMessage: null,
        });
      }

      const cmp = compareSemver(latest.version, this.currentVersion);
      if (cmp !== null && cmp > 0) {
        return this.emit({
          status: "available",
          availableVersion: latest.version,
          releaseNotes: normalizeReleaseNotes(latest.release.body),
          releaseUrl: latest.release.html_url ?? `${GITHUB_RELEASES_URL}/tag/v${latest.version}`,
          publishedAt: latest.release.published_at ?? null,
          canAutoInstall: false,
          unsupportedReason: DEV_UNSUPPORTED_REASON,
          checkedAt: new Date().toISOString(),
          errorMessage: null,
        });
      }

      return this.emit({
        status: "up_to_date",
        availableVersion: null,
        releaseNotes: null,
        releaseUrl: latest.release.html_url ?? GITHUB_RELEASES_URL,
        publishedAt: latest.release.published_at ?? null,
        canAutoInstall: false,
        unsupportedReason: DEV_UNSUPPORTED_REASON,
        checkedAt: new Date().toISOString(),
        errorMessage: null,
      });
    } catch (err) {
      return this.emit({
        status: "error",
        canAutoInstall: false,
        checkedAt: new Date().toISOString(),
        errorMessage:
          err instanceof Error ? err.message : "릴리스 확인 요청에 실패했습니다.",
      });
    }
  }

  async downloadUpdate(): Promise<AppUpdateState> {
    if (!this.isPackaged) {
      return this.emit({
        canAutoInstall: false,
        unsupportedReason: DEV_UNSUPPORTED_REASON,
      });
    }
    if (this.state.status === "downloaded" || this.state.status === "downloading") {
      return this.state;
    }
    this.emit({ status: "downloading", downloadPercent: 0, errorMessage: null });
    try {
      const adapter = await this.ensureAdapter();
      await adapter.downloadUpdate();
      return this.state;
    } catch (err) {
      return this.emit({
        status: "error",
        bytesPerSecond: null,
        errorMessage:
          err instanceof Error ? err.message : "업데이트 다운로드 중 오류가 발생했습니다.",
      });
    }
  }

  async installUpdate(): Promise<void> {
    if (!this.isPackaged || !this.state.canAutoInstall || this.state.status !== "downloaded") {
      throw new Error("설치할 준비가 된 업데이트 파일이 없습니다.");
    }
    const adapter = await this.ensureAdapter();
    await this.beforeQuitAndInstall?.();
    adapter.quitAndInstall(false, true);
  }
}
