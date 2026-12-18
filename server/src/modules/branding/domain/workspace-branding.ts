import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";

export class WorkspaceBranding {
  static readonly SINGLETON_ID = "default";
  static readonly DEFAULT_NAME = "Den";
  static readonly DEFAULT_TAGLINE = "AI 회사 본부 · 온톨로지 · 마켓스토어";
  static readonly DEFAULT_THEME_COLOR = "#111318";
  private static readonly HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

  readonly id: string;
  name: string;
  tagline: string;
  themeColor: string;
  logoVersion: number;
  logoFile: string | null;
  faviconFile: string | null;
  appleTouchIconFile: string | null;
  icon192File: string | null;
  icon512File: string | null;
  updatedByUserId: string | null;
  updatedAt: Date;

  private constructor(props: WorkspaceBrandingProps) {
    this.id = props.id;
    this.name = props.name;
    this.tagline = props.tagline;
    this.themeColor = props.themeColor;
    this.logoVersion = props.logoVersion;
    this.logoFile = props.logoFile;
    this.faviconFile = props.faviconFile;
    this.appleTouchIconFile = props.appleTouchIconFile;
    this.icon192File = props.icon192File;
    this.icon512File = props.icon512File;
    this.updatedByUserId = props.updatedByUserId;
    this.updatedAt = props.updatedAt;
  }

  static defaults(now = new Date()): WorkspaceBranding {
    return new WorkspaceBranding({
      id: WorkspaceBranding.SINGLETON_ID,
      name: WorkspaceBranding.DEFAULT_NAME,
      tagline: WorkspaceBranding.DEFAULT_TAGLINE,
      themeColor: WorkspaceBranding.DEFAULT_THEME_COLOR,
      logoVersion: 0,
      logoFile: null,
      faviconFile: null,
      appleTouchIconFile: null,
      icon192File: null,
      icon512File: null,
      updatedByUserId: null,
      updatedAt: now,
    });
  }

  static reconstitute(props: WorkspaceBrandingProps): WorkspaceBranding {
    return new WorkspaceBranding(props);
  }

  hasCustomLogo(): boolean {
    return Boolean(this.logoFile);
  }

  listStoredFiles(): string[] {
    return [
      this.logoFile,
      this.faviconFile,
      this.appleTouchIconFile,
      this.icon192File,
      this.icon512File,
    ].filter((value): value is string => Boolean(value));
  }

  updateIdentity(params: {
    name?: string;
    tagline?: string;
    themeColor?: string;
    updatedByUserId: string;
    now?: Date;
  }): void {
    const nextName = params.name !== undefined ? params.name.trim() : this.name;
    const nextTagline = params.tagline !== undefined ? params.tagline.trim() : this.tagline;
    const nextThemeColor =
      params.themeColor !== undefined ? params.themeColor.trim() : this.themeColor;

    const violations: Array<{ field: string; message: string }> = [];
    if (nextName.length < 1 || nextName.length > 40) {
      violations.push({
        field: "name",
        message: "워크스페이스 이름은 1자 이상 40자 이하로 입력해야 합니다.",
      });
    }
    if (nextTagline.length > 120) {
      violations.push({
        field: "tagline",
        message: "워크스페이스 설명은 120자 이하로 입력해야 합니다.",
      });
    }
    if (!WorkspaceBranding.HEX_COLOR_REGEX.test(nextThemeColor)) {
      violations.push({
        field: "themeColor",
        message: "테마 색상은 #RRGGBB 형식이어야 합니다.",
      });
    }
    if (violations.length > 0) {
      throw new DomainRuleViolation(
        violations[0]?.message ?? "워크스페이스 브랜딩 입력이 유효하지 않습니다.",
        violations,
      );
    }

    this.name = nextName;
    this.tagline = nextTagline;
    this.themeColor = nextThemeColor.toLowerCase();
    this.updatedByUserId = params.updatedByUserId;
    this.updatedAt = params.now ?? new Date();
  }

  applyCustomIcons(
    files: BrandingIconFileSet,
    updatedByUserId: string,
    now = new Date(),
  ): string[] {
    const previousFiles = this.listStoredFiles();
    this.logoFile = files.logoFile;
    this.faviconFile = files.faviconFile;
    this.appleTouchIconFile = files.appleTouchIconFile;
    this.icon192File = files.icon192File;
    this.icon512File = files.icon512File;
    this.logoVersion += 1;
    this.updatedByUserId = updatedByUserId;
    this.updatedAt = now;
    return previousFiles;
  }

  resetCustomIcons(updatedByUserId: string, now = new Date()): string[] {
    const previousFiles = this.listStoredFiles();
    this.logoFile = null;
    this.faviconFile = null;
    this.appleTouchIconFile = null;
    this.icon192File = null;
    this.icon512File = null;
    this.logoVersion += 1;
    this.updatedByUserId = updatedByUserId;
    this.updatedAt = now;
    return previousFiles;
  }

  resolveFileForSlot(slot: BrandingAssetSlot): string | null {
    switch (slot) {
      case "logo":
        return this.logoFile;
      case "favicon":
        return this.faviconFile;
      case "apple-touch-icon":
        return this.appleTouchIconFile;
      case "icon-192":
        return this.icon192File;
      case "icon-512":
        return this.icon512File;
    }
  }
}

export type BrandingAssetSlot =
  | "logo"
  | "favicon"
  | "apple-touch-icon"
  | "icon-192"
  | "icon-512";

export interface BrandingIconFileSet {
  logoFile: string;
  faviconFile: string;
  appleTouchIconFile: string;
  icon192File: string;
  icon512File: string;
}

export interface WorkspaceBrandingProps {
  id: string;
  name: string;
  tagline: string;
  themeColor: string;
  logoVersion: number;
  logoFile: string | null;
  faviconFile: string | null;
  appleTouchIconFile: string | null;
  icon192File: string | null;
  icon512File: string | null;
  updatedByUserId: string | null;
  updatedAt: Date;
}
