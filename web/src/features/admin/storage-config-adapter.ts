export type StorageDriver = "local_cas" | "s3" | "r2" | "custom";

export interface WorkspaceStorageConfig {
  driver: StorageDriver;
  bucket: string;
  region: string;
  endpoint: string;
  accessKeyId: string;
  hasSecretKey: boolean;
  publicCdnUrl: string;
  pathStyle: boolean;
}

const STORAGE_KEY = "coop:admin:storage-config:v1";

export const DEFAULT_STORAGE_CONFIG: WorkspaceStorageConfig = {
  driver: "local_cas",
  bucket: "",
  region: "auto",
  endpoint: "",
  accessKeyId: "",
  hasSecretKey: false,
  publicCdnUrl: "",
  pathStyle: false,
};

/**
 * `/api/v1/admin/storage` 백엔드 컨트롤러 보강 전까지 사용하는 로컬 어댑터 (ADR-0010 §3 · §5).
 * 서버 API가 추가되면 이 파일의 조회 · 저장 · 테스트 함수만 HTTP 호출로 교체합니다.
 */
export function loadStorageConfig(): WorkspaceStorageConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STORAGE_CONFIG };
    const parsed = JSON.parse(raw) as Partial<WorkspaceStorageConfig>;
    const driver: StorageDriver =
      parsed.driver === "s3" || parsed.driver === "r2" || parsed.driver === "custom"
        ? parsed.driver
        : "local_cas";
    return {
      driver,
      bucket: typeof parsed.bucket === "string" ? parsed.bucket : "",
      region: typeof parsed.region === "string" ? parsed.region : "auto",
      endpoint: typeof parsed.endpoint === "string" ? parsed.endpoint : "",
      accessKeyId: typeof parsed.accessKeyId === "string" ? parsed.accessKeyId : "",
      hasSecretKey: Boolean(parsed.hasSecretKey),
      publicCdnUrl: typeof parsed.publicCdnUrl === "string" ? parsed.publicCdnUrl : "",
      pathStyle: Boolean(parsed.pathStyle),
    };
  } catch {
    return { ...DEFAULT_STORAGE_CONFIG };
  }
}

export function saveStorageConfig(
  next: WorkspaceStorageConfig,
  secretKeyInput: string,
  clearedSecret: boolean,
): WorkspaceStorageConfig {
  const saved: WorkspaceStorageConfig = {
    ...next,
    hasSecretKey: clearedSecret ? false : secretKeyInput.length > 0 ? true : next.hasSecretKey,
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  return saved;
}

export function testStorageConnection(
  config: WorkspaceStorageConfig,
): { ok: boolean; message: string } {
  if (config.driver === "local_cas") {
    return { ok: true, message: "로컬 CAS 스토리지를 사용할 수 있어요." };
  }
  if (!config.bucket.trim() || !config.endpoint.trim() || !config.accessKeyId.trim()) {
    return {
      ok: false,
      message: "버킷 이름, 엔드포인트 URL, Access Key ID를 먼저 입력해 주세요.",
    };
  }
  return {
    ok: true,
    message: "입력 형식을 확인했어요. 서버 API 연결 시 실제 버킷 권한을 검증해요.",
  };
}
