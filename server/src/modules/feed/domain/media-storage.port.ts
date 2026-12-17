export interface StoredMediaResult {
  filename: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
}

export interface LoadedMediaResult {
  buffer: Buffer;
  mimeType: string;
}

export interface MediaStoragePort {
  saveImage(params: {
    buffer: Buffer;
    mimeType: string;
  }): Promise<StoredMediaResult>;
  readImage(filename: string): Promise<LoadedMediaResult | null>;
}

export const MEDIA_STORAGE_PORT = Symbol("MEDIA_STORAGE_PORT");
