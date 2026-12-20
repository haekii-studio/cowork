export interface StoredBlob {
  sha256: string;
  sizeBytes: number;
}

export interface StorageFacade {
  putBlob(buffer: Buffer): Promise<StoredBlob>;
  getBlob(sha256: string): Promise<Buffer | null>;
  hasBlob(sha256: string): Promise<boolean>;
}

export const STORAGE_FACADE_TOKEN = Symbol("STORAGE_FACADE");
