import crypto from "node:crypto";
import { DomainRuleViolation } from "../../../shared/domain/domain-rule-violation";
import type { EntityData } from "../../../shared/domain/entity-data";

/**
 * 워크스페이스 브랜딩 애그리거트(단일 인스턴스 설정)입니다.
 * 커스텀 로고가 없으면 기본 브랜드 로고로 폴백하며, 아이콘 교체·복원 시 logoVersion을 올려 캐시를 무효화합니다.
 */
export class WorkspaceBranding {
  static readonly SINGLETON_ID = "default";
  static readonly SERVER_VERSION = "0.3.0-rc.5";
  static readonly FALLBACK_HOST_ID = "00000000-0000-4000-8000-000000000000";
  static readonly DEFAULT_NAME = "Cowork";
  static readonly DEFAULT_TAGLINE = "팀의 대화와 사내 앱이 모이는 공간";
  static readonly DEFAULT_THEME_COLOR = "#111318";
  private static readonly HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

  readonly id!: string;
  readonly hostId!: string;
  readonly name!: string;
  readonly tagline!: string;
  readonly themeColor!: string;
  readonly logoVersion!: number;
  readonly logoFile!: string | null;
  readonly faviconFile!: string | null;
  readonly appleTouchIconFile!: string | null;
  readonly icon192File!: string | null;
  readonly icon512File!: string | null;
  readonly updatedByUserId!: string | null;
  readonly updatedAt!: Date;

  private constructor(data: EntityData<WorkspaceBranding>) {
    Object.assign(this, data);
  }

  static defaults(now: Date, hostId?: string): WorkspaceBranding {
    return new WorkspaceBranding({
      id: WorkspaceBranding.SINGLETON_ID,
      hostId: hostId ?? crypto.randomUUID(),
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

  static reconstitute(row: EntityData<WorkspaceBranding>): WorkspaceBranding {
    return new WorkspaceBranding(row);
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
    now: Date;
  }): void {
    const nextName = params.name !== undefined ? params.name.trim() : this.name;
    const nextTagline = params.tagline !== undefined ? params.tagline.trim() : this.tagline;
    const nextThemeColor =
      params.themeColor !== undefined ? params.themeColor.trim() : this.themeColor;

    const violations: Array<{ field: string; message: string }> = [];
    // 사이드바·모바일 앱 이름 가독성을 위해 워크스페이스 이름은 1~40자로 제한한다.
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

    this.assign({
      name: nextName,
      tagline: nextTagline,
      themeColor: nextThemeColor.toLowerCase(),
      updatedByUserId: params.updatedByUserId,
      updatedAt: params.now,
    });
  }

  applyCustomIcons(
    files: BrandingIconFileSet,
    updatedByUserId: string,
    now: Date,
  ): string[] {
    const previousFiles = this.listStoredFiles();
    this.assign({
      logoFile: files.logoFile,
      faviconFile: files.faviconFile,
      appleTouchIconFile: files.appleTouchIconFile,
      icon192File: files.icon192File,
      icon512File: files.icon512File,
      logoVersion: this.logoVersion + 1,
      updatedByUserId,
      updatedAt: now,
    });
    return previousFiles;
  }

  resetCustomIcons(updatedByUserId: string, now: Date): string[] {
    const previousFiles = this.listStoredFiles();
    this.assign({
      logoFile: null,
      faviconFile: null,
      appleTouchIconFile: null,
      icon192File: null,
      icon512File: null,
      logoVersion: this.logoVersion + 1,
      updatedByUserId,
      updatedAt: now,
    });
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

  private assign(patch: Partial<EntityData<WorkspaceBranding>>): void {
    Object.assign(this, patch);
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
