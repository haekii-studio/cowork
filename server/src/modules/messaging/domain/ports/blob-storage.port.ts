import type { ChatStorageDriver } from "../../messaging.facade";

export interface StoredChatBlob {
  storageDriver: ChatStorageDriver;
  storageKey: string;
  sizeBytes: number;
}

/**
 * 첨부 파일 바이너리 저장소 포트.
 * 기본 구현은 로컬 CAS(StorageFacade)이며, 추후 S3/R2 어댑터로 교체할 수 있습니다.
 */
export interface ChatBlobStoragePort {
  readonly driver: ChatStorageDriver;
  put(buffer: Buffer, options: { mimeType: string; fileName: string }): Promise<StoredChatBlob>;
  get(storageDriver: ChatStorageDriver, storageKey: string): Promise<Buffer | null>;
}

export const CHAT_BLOB_STORAGE_PORT = Symbol("CHAT_BLOB_STORAGE_PORT");
