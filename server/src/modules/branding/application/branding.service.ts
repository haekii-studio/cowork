import { Inject, Injectable, Logger } from "@nestjs/common";
import { BusinessException } from "../../../shared/error/business-exception";
import type { AuthPrincipal } from "../../identity";
import {
  BRANDING_ASSET_STORAGE,
  type BrandingAssetStoragePort,
  type LoadedBrandingAsset,
} from "../domain/branding-asset.storage";
import {
  WorkspaceBranding,
  type BrandingAssetSlot,
} from "../domain/workspace-branding";
import {
  WORKSPACE_BRANDING_REPOSITORY,
  type WorkspaceBrandingRepository,
} from "../domain/workspace-branding.repository";
import { BrandingErrorCode } from "./branding.error-code";
import type { UpdateBrandingRequest, UploadBrandingLogoRequest } from "./branding.requests";
import type { PublicBrandingView, WebAppManifestView } from "./branding.views";

@Injectable()
export class BrandingService {
  private static readonly DEFAULT_URLS = {
    logo: "/brand/default-logo.svg",
    favicon: "/brand/default-favicon.svg",
    appleTouchIcon: "/brand/default-apple-touch-icon.png",
    icon192: "/brand/default-icon-192.png",
    icon512: "/brand/default-icon-512.png",
  } as const;

  private static readonly VALID_SLOTS = new Set<BrandingAssetSlot>([
    "logo",
    "favicon",
    "apple-touch-icon",
    "icon-192",
    "icon-512",
  ]);

  private readonly logger = new Logger(BrandingService.name);

  constructor(
    @Inject(WORKSPACE_BRANDING_REPOSITORY)
    private readonly repository: WorkspaceBrandingRepository,
    @Inject(BRANDING_ASSET_STORAGE)
    private readonly storage: BrandingAssetStoragePort,
  ) {}

  async getPublicBranding(): Promise<PublicBrandingView> {
    const branding = (await this.repository.findDefault()) ?? WorkspaceBranding.defaults();
    return BrandingService.toPublicView(branding);
  }

  async updateBranding(
    principal: AuthPrincipal,
    input: UpdateBrandingRequest,
  ): Promise<PublicBrandingView> {
    const branding = (await this.repository.findDefault()) ?? WorkspaceBranding.defaults();
    branding.updateIdentity({
      name: input.name,
      tagline: input.tagline,
      themeColor: input.themeColor,
      updatedByUserId: principal.userId,
    });
    await this.repository.save(branding);
    return BrandingService.toPublicView(branding);
  }

  async uploadLogoSet(
    principal: AuthPrincipal,
    input: UploadBrandingLogoRequest,
  ): Promise<PublicBrandingView> {
    const branding = (await this.repository.findDefault()) ?? WorkspaceBranding.defaults();
    const savedFiles: string[] = [];

    try {
      const logoFile = await this.storage.saveAsset({
        prefix: "logo",
        mimeType: input.logo.mimeType,
        buffer: BrandingService.decodeBase64(input.logo.dataBase64),
      });
      savedFiles.push(logoFile);

      const faviconFile = await this.storage.saveAsset({
        prefix: "favicon",
        mimeType: input.favicon.mimeType,
        buffer: BrandingService.decodeBase64(input.favicon.dataBase64),
      });
      savedFiles.push(faviconFile);

      const appleTouchIconFile = await this.storage.saveAsset({
        prefix: "apple-touch-icon",
        mimeType: input.appleTouchIcon.mimeType,
        buffer: BrandingService.decodeBase64(input.appleTouchIcon.dataBase64),
      });
      savedFiles.push(appleTouchIconFile);

      const icon192File = await this.storage.saveAsset({
        prefix: "icon-192",
        mimeType: input.icon192.mimeType,
        buffer: BrandingService.decodeBase64(input.icon192.dataBase64),
      });
      savedFiles.push(icon192File);

      const icon512File = await this.storage.saveAsset({
        prefix: "icon-512",
        mimeType: input.icon512.mimeType,
        buffer: BrandingService.decodeBase64(input.icon512.dataBase64),
      });
      savedFiles.push(icon512File);

      const previousFiles = branding.applyCustomIcons(
        {
          logoFile,
          faviconFile,
          appleTouchIconFile,
          icon192File,
          icon512File,
        },
        principal.userId,
      );

      await this.repository.save(branding);
      await this.storage.deleteFiles(previousFiles);
      return BrandingService.toPublicView(branding);
    } catch (err) {
      await this.storage.deleteFiles(savedFiles);
      throw err;
    }
  }

  async resetLogo(principal: AuthPrincipal): Promise<PublicBrandingView> {
    const branding = (await this.repository.findDefault()) ?? WorkspaceBranding.defaults();
    const previousFiles = branding.resetCustomIcons(principal.userId);
    await this.repository.save(branding);
    await this.storage.deleteFiles(previousFiles);
    return BrandingService.toPublicView(branding);
  }

  async readAsset(slotRaw: string): Promise<LoadedBrandingAsset> {
    if (!BrandingService.VALID_SLOTS.has(slotRaw as BrandingAssetSlot)) {
      throw new BusinessException(BrandingErrorCode.INVALID_SLOT);
    }
    const slot = slotRaw as BrandingAssetSlot;
    const branding = await this.repository.findDefault();
    const filename = branding?.resolveFileForSlot(slot) ?? null;
    if (!filename) {
      throw new BusinessException(BrandingErrorCode.ASSET_NOT_FOUND);
    }
    const loaded = await this.storage.readAsset(filename);
    if (!loaded) {
      throw new BusinessException(BrandingErrorCode.ASSET_NOT_FOUND);
    }
    return loaded;
  }

  async buildWebManifest(): Promise<WebAppManifestView> {
    const view = await this.getPublicBranding();
    const shortName = view.name.length > 16 ? view.name.slice(0, 16).trim() : view.name;
    return {
      name: view.name,
      short_name: shortName || WorkspaceBranding.DEFAULT_NAME,
      description: view.tagline || WorkspaceBranding.DEFAULT_TAGLINE,
      theme_color: view.themeColor,
      background_color: view.themeColor,
      display: "standalone",
      start_url: "/",
      scope: "/",
      icons: [
        {
          src: view.icon192Url,
          sizes: "192x192",
          type: "image/png",
          purpose: "any",
        },
        {
          src: view.icon512Url,
          sizes: "512x512",
          type: "image/png",
          purpose: "any",
        },
        {
          src: view.icon512Url,
          sizes: "512x512",
          type: "image/png",
          purpose: "maskable",
        },
      ],
    };
  }

  async renderSpaHtml(templateHtml: string): Promise<string> {
    try {
      const view = await this.getPublicBranding();
      const titleText = view.tagline ? `${view.name} — ${view.tagline}` : view.name;
      const escapedTitle = BrandingService.escapeHtml(titleText);
      const escapedName = BrandingService.escapeHtml(view.name);
      const escapedThemeColor = BrandingService.escapeHtml(view.themeColor);
      const escapedFavicon = BrandingService.escapeHtml(view.faviconUrl);
      const escapedAppleIcon = BrandingService.escapeHtml(view.appleTouchIconUrl);
      const faviconType = view.hasCustomLogo ? "image/png" : "image/svg+xml";

      let html = templateHtml;
      html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapedTitle}</title>`);
      html = html.replace(
        /<meta\s+name="theme-color"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="theme-color" content="${escapedThemeColor}" />`,
      );
      html = html.replace(
        /<meta\s+name="apple-mobile-web-app-title"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="apple-mobile-web-app-title" content="${escapedName}" />`,
      );
      html = html.replace(
        /<link\s+rel="icon"[^>]*\/?>/i,
        `<link rel="icon" type="${faviconType}" href="${escapedFavicon}" />`,
      );
      html = html.replace(
        /<link\s+rel="apple-touch-icon"[^>]*\/?>/i,
        `<link rel="apple-touch-icon" sizes="180x180" href="${escapedAppleIcon}" />`,
      );
      return html;
    } catch (err) {
      this.logger.warn(
        `브랜딩 HTML 치환 중 오류가 발생해 기본 템플릿을 반환합니다: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return templateHtml;
    }
  }

  private static toPublicView(branding: WorkspaceBranding): PublicBrandingView {
    const custom = branding.hasCustomLogo();
    const version = branding.logoVersion;
    return {
      name: branding.name,
      tagline: branding.tagline,
      themeColor: branding.themeColor,
      hasCustomLogo: custom,
      logoVersion: version,
      logoUrl: custom
        ? `/api/v1/branding/assets/logo?v=${version}`
        : BrandingService.DEFAULT_URLS.logo,
      faviconUrl: custom
        ? `/api/v1/branding/assets/favicon?v=${version}`
        : BrandingService.DEFAULT_URLS.favicon,
      appleTouchIconUrl: custom
        ? `/api/v1/branding/assets/apple-touch-icon?v=${version}`
        : BrandingService.DEFAULT_URLS.appleTouchIcon,
      icon192Url: custom
        ? `/api/v1/branding/assets/icon-192?v=${version}`
        : BrandingService.DEFAULT_URLS.icon192,
      icon512Url: custom
        ? `/api/v1/branding/assets/icon-512?v=${version}`
        : BrandingService.DEFAULT_URLS.icon512,
      updatedAt: branding.updatedAt.toISOString(),
    };
  }

  private static decodeBase64(raw: string): Buffer {
    const cleaned = raw.replace(/^data:[^;]+;base64,/, "").trim();
    if (!cleaned || !/^[A-Za-z0-9+/=\r\n]+$/.test(cleaned)) {
      throw new BusinessException(
        BrandingErrorCode.UNSUPPORTED_ASSET,
        "유효하지 않은 Base64 이미지 데이터입니다.",
      );
    }
    return Buffer.from(cleaned, "base64");
  }

  private static escapeHtml(value: string): string {
    return value
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }
}
