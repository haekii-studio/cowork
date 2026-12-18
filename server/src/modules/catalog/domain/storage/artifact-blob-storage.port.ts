export const ARTIFACT_BLOB_STORAGE_TOKEN = Symbol("ARTIFACT_BLOB_STORAGE");

export interface StoredArtifactBlob {
  sha256: string;
  sizeBytes: number;
}

/**
 * 스킬 첨부 파일(텍스트·스크립트·바이너리 자산)의 실물을 내용 주소 지정 방식(CAS)으로 보관하는 저장소 포트입니다.
 */
export interface ArtifactBlobStoragePort {
  putBlob(buffer: Buffer): Promise<StoredArtifactBlob>;
  getBlob(sha256: string): Promise<Buffer | null>;
  hasBlob(sha256: string): Promise<boolean>;
}
