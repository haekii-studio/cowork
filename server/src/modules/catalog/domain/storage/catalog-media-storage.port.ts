export interface StoredCatalogMediaResult {
  readonly filename: string;
  readonly url: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
}

export interface LoadedCatalogMediaResult {
  readonly buffer: Buffer;
  readonly mimeType: string;
}

export const CATALOG_MEDIA_STORAGE_TOKEN = Symbol("CATALOG_MEDIA_STORAGE_TOKEN");

/** 마켓스토어 상품 아이콘·스크린샷 이미지를 저장·조회하는 포트입니다. */
export interface CatalogMediaStoragePort {
  saveImage(params: { buffer: Buffer; mimeType: string }): Promise<StoredCatalogMediaResult>;
  readImage(filename: string): Promise<LoadedCatalogMediaResult | null>;
}
