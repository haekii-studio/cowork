import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Clock } from "../src/shared/domain/clock";
import { DomainRuleViolation } from "../src/shared/domain/domain-rule-violation";
import { getEnv, resetEnvCacheForTest } from "../src/shared/config/env";
import { BusinessException } from "../src/shared/error/business-exception";
import type { DbExecutor, DrizzleDb } from "../src/shared/persistence/database.tokens";
import { DrizzleTxManager, type TxManager } from "../src/shared/persistence/tx-manager";
import type { BrandingQuery } from "../src/modules/branding/application/branding.query";
import { BrandingService } from "../src/modules/branding/application/branding.service";
import type { PublicBrandingView } from "../src/modules/branding/application/branding.views";
import type {
  BrandingAssetStoragePort,
  LoadedBrandingAsset,
} from "../src/modules/branding/domain/branding-asset.storage";
import {
  WorkspaceBranding,
  type BrandingAssetSlot,
} from "../src/modules/branding/domain/workspace-branding";
import type { WorkspaceBrandingRepository } from "../src/modules/branding/domain/workspace-branding.repository";
import { LocalBrandingAssetStorage } from "../src/modules/branding/infrastructure/local-branding-asset.storage";

class FixedClock implements Clock {
  constructor(private current: Date) {}

  now(): Date {
    return this.current;
  }

  advanceTo(next: Date): void {
    this.current = next;
  }
}

class FakeTxManager implements TxManager {
  readTxCount = 0;
  writeTxCount = 0;

  async inWriteTx<T>(fn: () => Promise<T>): Promise<T> {
    this.writeTxCount += 1;
    return fn();
  }

  async inReadTx<T>(fn: () => Promise<T>): Promise<T> {
    this.readTxCount += 1;
    return fn();
  }

  current(): DbExecutor {
    throw new Error("FakeTxManager.current()는 단위 테스트에서 직접 호출되지 않습니다.");
  }
}

class InMemoryBrandingRepository implements WorkspaceBrandingRepository {
  current: WorkspaceBranding | null = null;

  async findDefault(): Promise<WorkspaceBranding | null> {
    return this.current;
  }

  async save(branding: WorkspaceBranding): Promise<void> {
    this.current = branding;
  }
}

class InMemoryBrandingQuery implements BrandingQuery {
  constructor(private readonly repo: InMemoryBrandingRepository) {}

  async findPublicBranding(fallbackNow: Date): Promise<PublicBrandingView> {
    const b = this.repo.current ?? WorkspaceBranding.defaults(fallbackNow);
    const custom = b.hasCustomLogo();
    const v = b.logoVersion;
    return {
      hostId: b.hostId,
      serverVersion: WorkspaceBranding.SERVER_VERSION,
      name: b.name,
      tagline: b.tagline,
      themeColor: b.themeColor,
      hasCustomLogo: custom,
      logoVersion: v,
      logoUrl: custom ? `/api/v1/branding/assets/logo?v=${v}` : "/brand/default-logo.svg",
      faviconUrl: custom ? `/api/v1/branding/assets/favicon?v=${v}` : "/brand/default-favicon.svg",
      appleTouchIconUrl: custom
        ? `/api/v1/branding/assets/apple-touch-icon?v=${v}`
        : "/brand/default-apple-touch-icon.png",
      icon192Url: custom
        ? `/api/v1/branding/assets/icon-192?v=${v}`
        : "/brand/default-icon-192.png",
      icon512Url: custom
        ? `/api/v1/branding/assets/icon-512?v=${v}`
        : "/brand/default-icon-512.png",
      updatedAt: b.updatedAt.toISOString(),
    };
  }

  async findAssetFilename(slot: BrandingAssetSlot): Promise<string | null> {
    return this.repo.current?.resolveFileForSlot(slot) ?? null;
  }
}

class InMemoryBrandingStorage implements BrandingAssetStoragePort {
  files = new Map<string, LoadedBrandingAsset>();
  deleted: string[] = [];

  async saveAsset(params: {
    prefix: string;
    buffer: Buffer;
    mimeType: string;
  }): Promise<string> {
    const ext = params.mimeType === "image/svg+xml" ? "svg" : "png";
    const filename = `${params.prefix}-00000000-0000-0000-0000-000000000001.${ext}`;
    this.files.set(filename, {
      buffer: params.buffer,
      mimeType: params.mimeType,
      isSvg: ext === "svg",
    });
    return filename;
  }

  async readAsset(filename: string): Promise<LoadedBrandingAsset | null> {
    return this.files.get(filename) ?? null;
  }

  async deleteFiles(filenames: readonly string[]): Promise<void> {
    for (const f of filenames) {
      this.deleted.push(f);
      this.files.delete(f);
    }
  }
}

const MINIMAL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=";

describe("WorkspaceBranding 도메인 · 서비스 · TxManager 가드", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    delete process.env.DEN_UPLOAD_DIR;
    delete process.env.COOP_UPLOAD_DIR;
    delete process.env.COWORK_UPLOAD_DIR;
    delete process.env.FELLOW_UPLOAD_DIR;
    delete process.env.DEN_PUBLIC_URL;
    delete process.env.COOP_PUBLIC_URL;
    delete process.env.COWORK_PUBLIC_URL;
    delete process.env.FELLOW_PUBLIC_URL;
    delete process.env.DEN_LLM_MODEL;
    delete process.env.COOP_LLM_MODEL;
    delete process.env.COWORK_LLM_MODEL;
    delete process.env.FELLOW_LLM_MODEL;
    resetEnvCacheForTest();
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        await fs.rm(dir, { recursive: true, force: true });
      }
    }
  });

  it("기본값 생성과 이름·테마 색상 검증 규칙을 지킨다", () => {
    const now = new Date("2026-12-18T00:00:00.000Z");
    const branding = WorkspaceBranding.defaults(now);
    expect(branding.name).toBe("Fellow");
    expect(branding.hasCustomLogo()).toBe(false);

    branding.updateIdentity({
      name: "  Haekii Studio  ",
      tagline: "AI 회사 본부",
      themeColor: "#E04538",
      updatedByUserId: "u-1",
      now,
    });
    expect(branding.name).toBe("Haekii Studio");
    expect(branding.themeColor).toBe("#e04538");

    expect(() =>
      branding.updateIdentity({
        name: "   ",
        themeColor: "red",
        updatedByUserId: "u-1",
        now,
      }),
    ).toThrow(DomainRuleViolation);
  });

  it("읽기·쓰기 트랜잭션 분리와 커스텀 로고 업로드·초기화, 매니페스트·HTML 치환을 수행한다", async () => {
    const tx = new FakeTxManager();
    const clock = new FixedClock(new Date("2026-12-18T00:00:00.000Z"));
    const repo = new InMemoryBrandingRepository();
    const query = new InMemoryBrandingQuery(repo);
    const storage = new InMemoryBrandingStorage();
    const service = new BrandingService(tx, clock, query, repo, storage);

    const initial = await service.getPublicBranding();
    expect(initial.hostId).toBeTruthy();
    expect(initial.serverVersion).toBe(WorkspaceBranding.SERVER_VERSION);
    expect(initial.hasCustomLogo).toBe(false);
    expect(initial.logoUrl).toBe("/brand/default-logo.svg");
    expect(tx.readTxCount).toBe(1);

    const principal = {
      userId: "admin-1",
      email: "admin@example.com",
      displayName: "Admin",
      role: "owner" as const,
      authType: "session" as const,
      scopes: [] as const,
      allowedProjectIds: null,
    };

    const updatedBranding = await service.updateBranding(principal, {
      name: "Haekii <HQ>",
      tagline: "우리 팀 AI 본부",
      themeColor: "#1b1f2a",
    });
    expect(updatedBranding.hostId).toBe(repo.current?.hostId);
    expect(updatedBranding.serverVersion).toBe(WorkspaceBranding.SERVER_VERSION);
    const persistedHostId = updatedBranding.hostId;
    expect(tx.writeTxCount).toBe(1);

    const uploaded = await service.uploadLogoSet(principal, {
      logo: { mimeType: "image/png", dataBase64: MINIMAL_PNG_BASE64 },
      favicon: { mimeType: "image/png", dataBase64: MINIMAL_PNG_BASE64 },
      appleTouchIcon: { mimeType: "image/png", dataBase64: MINIMAL_PNG_BASE64 },
      icon192: { mimeType: "image/png", dataBase64: MINIMAL_PNG_BASE64 },
      icon512: { mimeType: "image/png", dataBase64: MINIMAL_PNG_BASE64 },
    });

    expect(uploaded.hostId).toBe(persistedHostId);
    expect(uploaded.hasCustomLogo).toBe(true);
    expect(uploaded.logoVersion).toBe(1);
    expect(uploaded.logoUrl).toBe("/api/v1/branding/assets/logo?v=1");
    expect(uploaded.faviconUrl).toBe("/api/v1/branding/assets/favicon?v=1");
    expect(tx.writeTxCount).toBe(2);

    const manifest = await service.buildWebManifest();
    expect(manifest.name).toBe("Haekii <HQ>");
    expect(manifest.theme_color).toBe("#1b1f2a");
    expect(manifest.icons[0]?.src).toBe("/api/v1/branding/assets/icon-192?v=1");

    const template = `<!doctype html><html><head>
      <meta name="theme-color" content="#111318" />
      <meta name="apple-mobile-web-app-title" content="Fellow" />
      <link rel="icon" type="image/svg+xml" href="/brand/default-favicon.svg" />
      <link rel="apple-touch-icon" sizes="180x180" href="/brand/default-apple-touch-icon.png" />
      <title>Fellow</title>
    </head></html>`;
    const rendered = await service.renderSpaHtml(template);
    expect(rendered).toContain("<title>Haekii &lt;HQ&gt; — 우리 팀 AI 본부</title>");
    expect(rendered).toContain('content="Haekii &lt;HQ&gt;"');
    expect(rendered).toContain('href="/api/v1/branding/assets/favicon?v=1"');
    expect(rendered).toContain('href="/api/v1/branding/assets/apple-touch-icon?v=1"');

    const reset = await service.resetLogo(principal);
    expect(reset.hostId).toBe(persistedHostId);
    expect(reset.hasCustomLogo).toBe(false);
    expect(reset.logoVersion).toBe(2);
    expect(reset.logoUrl).toBe("/brand/default-logo.svg");
    expect(storage.deleted.length).toBe(5);
    expect(tx.writeTxCount).toBe(3);
  });

  it("DrizzleTxManager는 inReadTx 내부에서 inWriteTx 중첩 호출 시 즉시 예외를 던진다", async () => {
    const fakeDb = {
      transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => fn({}),
    } as unknown as DrizzleDb;
    const txManager = new DrizzleTxManager(fakeDb);

    await expect(
      txManager.inReadTx(async () => txManager.inWriteTx(async () => "should-fail")),
    ).rejects.toThrow("읽기 전용 트랜잭션(inReadTx) 내부에서 쓰기 트랜잭션(inWriteTx)을 호출할 수 없습니다.");
  });

  it("LocalBrandingAssetStorage는 스크립트가 포함된 SVG를 차단하고 정상 SVG/PNG를 저장한다", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "den-branding-"));
    tempDirs.push(tmp);
    process.env.FELLOW_UPLOAD_DIR = tmp;
    resetEnvCacheForTest();

    const storage = new LocalBrandingAssetStorage();

    await expect(
      storage.saveAsset({
        prefix: "logo",
        mimeType: "image/svg+xml",
        buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      }),
    ).rejects.toThrow(BusinessException);

    const savedSvg = await storage.saveAsset({
      prefix: "logo",
      mimeType: "image/svg+xml",
      buffer: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg>',
      ),
    });
    const loaded = await storage.readAsset(savedSvg);
    expect(loaded?.isSvg).toBe(true);
    expect(loaded?.mimeType).toBe("image/svg+xml");

    const savedPng = await storage.saveAsset({
      prefix: "favicon",
      mimeType: "image/png",
      buffer: Buffer.from(MINIMAL_PNG_BASE64, "base64"),
    });
    const loadedPng = await storage.readAsset(savedPng);
    expect(loadedPng?.isSvg).toBe(false);
    expect(loadedPng?.mimeType).toBe("image/png");
  });

  it("환경변수는 FELLOW_* > COWORK_* > COOP_* > DEN_* 우선순위로 정규 키(FELLOW_*)에 매핑된다", () => {
    delete process.env.FELLOW_PUBLIC_URL;
    delete process.env.FELLOW_LLM_MODEL;
    delete process.env.COWORK_PUBLIC_URL;
    delete process.env.COWORK_LLM_MODEL;
    delete process.env.COOP_PUBLIC_URL;
    delete process.env.COOP_LLM_MODEL;
    process.env.DEN_PUBLIC_URL = "https://legacy-den.example.org";
    process.env.DEN_LLM_MODEL = "gpt-4o-mini";
    resetEnvCacheForTest();

    const denEnv = getEnv();
    expect(denEnv.FELLOW_PUBLIC_URL).toBe("https://legacy-den.example.org");
    expect(denEnv.FELLOW_LLM_MODEL).toBe("gpt-4o-mini");

    process.env.COOP_PUBLIC_URL = "https://legacy-coop.example.org";
    process.env.COOP_LLM_MODEL = "gpt-4.1-mini";
    resetEnvCacheForTest();

    const coopEnv = getEnv();
    expect(coopEnv.FELLOW_PUBLIC_URL).toBe("https://legacy-coop.example.org");
    expect(coopEnv.FELLOW_LLM_MODEL).toBe("gpt-4.1-mini");

    process.env.COWORK_PUBLIC_URL = "https://legacy-cowork.example.org";
    process.env.COWORK_LLM_MODEL = "gpt-4.1";
    resetEnvCacheForTest();

    const coworkEnv = getEnv();
    expect(coworkEnv.FELLOW_PUBLIC_URL).toBe("https://legacy-cowork.example.org");
    expect(coworkEnv.FELLOW_LLM_MODEL).toBe("gpt-4.1");

    process.env.FELLOW_PUBLIC_URL = "https://fellow.example.org";
    process.env.FELLOW_LLM_MODEL = "gpt-5";
    resetEnvCacheForTest();

    const fellowEnv = getEnv();
    expect(fellowEnv.FELLOW_PUBLIC_URL).toBe("https://fellow.example.org");
    expect(fellowEnv.FELLOW_LLM_MODEL).toBe("gpt-5");
  });

  it("buildWebManifest는 id·launch_handler·shortcuts·share_target·maskable·related_applications를 반환한다", async () => {
    const repo = new InMemoryBrandingRepository();
    const query = new InMemoryBrandingQuery(repo);
    const storage = new InMemoryBrandingStorage();
    const tx = new FakeTxManager();
    const clock = new FixedClock(new Date("2026-12-31T00:00:00.000Z"));
    const service = new BrandingService(tx, clock, query, repo, storage);

    delete process.env.FELLOW_PUBLIC_URL;
    delete process.env.COWORK_PUBLIC_URL;
    delete process.env.COOP_PUBLIC_URL;
    delete process.env.DEN_PUBLIC_URL;
    resetEnvCacheForTest();

    const manifest = await service.buildWebManifest();
    expect(manifest.id).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.launch_handler).toEqual({ client_mode: "focus-existing" });
    expect(manifest.shortcuts.map((s) => s.url)).toEqual(["/inbox", "/search", "/plugins"]);
    expect(manifest.share_target.action).toBe("/share-target");
    expect(manifest.share_target.method).toBe("POST");
    expect(manifest.icons.find((i) => i.purpose === "maskable")?.src).toBe(
      "/brand/default-icon-512-maskable.png",
    );
    expect(manifest.related_applications).toEqual([
      {
        platform: "webapp",
        url: "http://localhost:3000/manifest.webmanifest",
      },
    ]);

    process.env.FELLOW_PUBLIC_URL = "https://fellow.example.org";
    resetEnvCacheForTest();

    const prodManifest = await service.buildWebManifest();
    expect(prodManifest.related_applications).toEqual([
      {
        platform: "webapp",
        url: "https://fellow.example.org/manifest.webmanifest",
      },
    ]);
  });
});
