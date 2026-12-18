export const BRANDING_ASSET_STORAGE = Symbol("BRANDING_ASSET_STORAGE");

export interface LoadedBrandingAsset {
  buffer: Buffer;
  mimeType: string;
  isSvg: boolean;
}

export interface BrandingAssetStoragePort {
  saveAsset(params: {
    prefix: string;
    buffer: Buffer;
    mimeType: string;
  }): Promise<string>;
  readAsset(filename: string): Promise<LoadedBrandingAsset | null>;
  deleteFiles(filenames: readonly string[]): Promise<void>;
}
