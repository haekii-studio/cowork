import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DomainRuleViolation } from "../src/shared/domain/domain-rule-violation";
import { resetEnvCacheForTest } from "../src/shared/config/env";
import { BusinessException } from "../src/shared/error/business-exception";
import { BrandingService } from "../src/modules/branding/application/branding.service";
import type {
  BrandingAssetStoragePort,
  LoadedBrandingAsset,
} from "../src/modules/branding/domain/branding-asset.storage";
import { WorkspaceBranding } from "../src/modules/branding/domain/workspace-branding";
import type { WorkspaceBrandingRepository } from "../src/modules/branding/domain/workspace-branding.repository";
import { LocalBrandingAssetStorage } from "../src/modules/branding/infrastructure/local-branding-asset.storage";

class InMemoryBrandingRepository implements WorkspaceBrandingRepository {
  current: WorkspaceBranding | null = null;

  async findDefault(): Promise<WorkspaceBranding | null> {
    return this.current;
  }

  async save(branding: WorkspaceBranding): Promise<void> {
    this.current = branding;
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

describe("WorkspaceBranding 도메인 및 서비스", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    delete process.env.DEN_UPLOAD_DIR;
    resetEnvCacheForTest();
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        await fs.rm(dir, { recursive: true, force: true });
      }
    }
  });

  it("기본값 생성과 이름·테마 색상 검증 규칙을 지킨다", () => {
    const branding = WorkspaceBranding.defaults();
    expect(branding.name).toBe("Den");
    expect(branding.hasCustomLogo()).toBe(false);

    branding.updateIdentity({
      name: "  Haekii Studio  ",
      tagline: "AI 회사 본부",
      themeColor: "#E04538",
      updatedByUserId: "u-1",
    });
    expect(branding.name).toBe("Haekii Studio");
    expect(branding.themeColor).toBe("#e04538");

    expect(() =>
      branding.updateIdentity({
        name: "   ",
        themeColor: "red",
        updatedByUserId: "u-1",
      }),
    ).toThrow(DomainRuleViolation);
  });

  it("커스텀 로고 업로드·초기화 시 버전 증가, 이전 파일 정리, 매니페스트 및 HTML 치환을 수행한다", async () => {
    const repo = new InMemoryBrandingRepository();
    const storage = new InMemoryBrandingStorage();
    const service = new BrandingService(repo, storage);

    const initial = await service.getPublicBranding();
    expect(initial.hasCustomLogo).toBe(false);
    expect(initial.logoUrl).toBe("/brand/default-logo.svg");

    const principal = {
      userId: "admin-1",
      email: "admin@example.com",
      displayName: "Admin",
      role: "owner" as const,
      authType: "session" as const,
      scopes: [] as const,
      allowedProjectIds: null,
    };

    await service.updateBranding(principal, {
      name: "Haekii <HQ>",
      tagline: "우리 팀 AI 본부",
      themeColor: "#1b1f2a",
    });

    const uploaded = await service.uploadLogoSet(principal, {
      logo: { mimeType: "image/png", dataBase64: MINIMAL_PNG_BASE64 },
      favicon: { mimeType: "image/png", dataBase64: MINIMAL_PNG_BASE64 },
      appleTouchIcon: { mimeType: "image/png", dataBase64: MINIMAL_PNG_BASE64 },
      icon192: { mimeType: "image/png", dataBase64: MINIMAL_PNG_BASE64 },
      icon512: { mimeType: "image/png", dataBase64: MINIMAL_PNG_BASE64 },
    });

    expect(uploaded.hasCustomLogo).toBe(true);
    expect(uploaded.logoVersion).toBe(1);
    expect(uploaded.logoUrl).toBe("/api/v1/branding/assets/logo?v=1");
    expect(uploaded.faviconUrl).toBe("/api/v1/branding/assets/favicon?v=1");

    const manifest = await service.buildWebManifest();
    expect(manifest.name).toBe("Haekii <HQ>");
    expect(manifest.theme_color).toBe("#1b1f2a");
    expect(manifest.icons[0]?.src).toBe("/api/v1/branding/assets/icon-192?v=1");

    const template = `<!doctype html><html><head>
      <meta name="theme-color" content="#111318" />
      <meta name="apple-mobile-web-app-title" content="Den" />
      <link rel="icon" type="image/svg+xml" href="/brand/default-favicon.svg" />
      <link rel="apple-touch-icon" sizes="180x180" href="/brand/default-apple-touch-icon.png" />
      <title>Den</title>
    </head></html>`;
    const rendered = await service.renderSpaHtml(template);
    expect(rendered).toContain("<title>Haekii &lt;HQ&gt; — 우리 팀 AI 본부</title>");
    expect(rendered).toContain('content="Haekii &lt;HQ&gt;"');
    expect(rendered).toContain('href="/api/v1/branding/assets/favicon?v=1"');
    expect(rendered).toContain('href="/api/v1/branding/assets/apple-touch-icon?v=1"');

    const reset = await service.resetLogo(principal);
    expect(reset.hasCustomLogo).toBe(false);
    expect(reset.logoVersion).toBe(2);
    expect(reset.logoUrl).toBe("/brand/default-logo.svg");
    expect(storage.deleted.length).toBe(5);
  });

  it("LocalBrandingAssetStorage는 스크립트가 포함된 SVG를 차단하고 정상 SVG/PNG를 저장한다", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "den-branding-"));
    tempDirs.push(tmp);
    process.env.DEN_UPLOAD_DIR = tmp;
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
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg>'),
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
});
