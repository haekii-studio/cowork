import type { StorageDriver } from "../../domain/storage-settings";

export interface WorkspaceStorageView {
  driver: StorageDriver;
  bucket: string;
  region: string;
  endpoint: string;
  accessKeyId: string;
  hasSecretKey: boolean;
  publicCdnUrl: string;
  pathStyle: boolean;
  updatedAt: string;
}

export interface TestStorageResultView {
  ok: boolean;
  message: string;
}
