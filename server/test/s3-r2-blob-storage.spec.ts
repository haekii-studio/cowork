import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { MediaBlobIngestor } from "../src/modules/storage/application/media-blob-ingestor";
import { StorageSettingsService } from "../src/modules/storage/application/settings/storage-settings.service";
import type { BlobStoragePort } from "../src/modules/storage/domain/blob-storage.port";
import type { StorageAttachment } from "../src/modules/storage/domain/storage-attachment";
import type { StorageBlob, StorageDriver } from "../src/modules/storage/domain/storage-blob";
import type { StorageBlobRepository } from "../src/modules/storage/domain/storage-blob.repository";
import type { StorageBlobVariant } from "../src/modules/storage/domain/storage-blob-variant";
import { WorkspaceStorageSettings } from "../src/modules/storage/domain/storage-settings";
import type { StorageSettingsRepository } from "../src/modules/storage/domain/storage-settings.repository";
import { LocalCasBlobStorage } from "../src/modules/storage/infrastructure/local-cas-blob.storage";
import { RoutingBlobStorage } from "../src/modules/storage/infrastructure/routing-blob.storage";
import { S3SigV4Client } from "../src/modules/storage/infrastructure/s3-sigv4-client";
import { SharpImageProcessor } from "../src/modules/storage/infrastructure/sharp-image.processor";
import { getEnv } from "../src/shared/config/env";
import { FixedClock } from "../src/shared/domain/clock";
import type { TxManager } from "../src/shared/persistence/tx-manager";
import { encryptSecret } from "../src/shared/security/secret-box";

const BASE_TIME = new Date("2026-12-29T07:30:00.000Z");

function createFakeTx(): TxManager {
  return {
    inReadTx: async <T>(fn: () => Promise<T>) => fn(),
    inWriteTx: async <T>(fn: () => Promise<T>) => fn(),
    current: () => {
      throw new Error("인메모리 테스트에서 current()는 호출되지 않습니다.");
    },
  } as unknown as TxManager;
}

interface MockS3ServerHandle {
  endpoint: string;
  objects: Map<string, Buffer>;
  requests: Array<{ method: string; url: string; auth: string; sha256: string }>;
  close: () => Promise<void>;
}

async function startMockS3Server(options?: {
  statusOverride?: { status: number; code?: string };
}): Promise<MockS3ServerHandle> {
  const objects = new Map<string, Buffer>();
  const requests: Array<{ method: string; url: string; auth: string; sha256: string }> = [];

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const method = req.method ?? "GET";
      const url = req.url ?? "/";
      requests.push({
        method,
        url,
        auth: String(req.headers.authorization ?? ""),
        sha256: String(req.headers["x-amz-content-sha256"] ?? ""),
      });

      if (options?.statusOverride) {
        const xml = options.statusOverride.code
          ? `<Error><Code>${options.statusOverride.code}</Code></Error>`
          : "";
        res.statusCode = options.statusOverride.status;
        res.setHeader("Content-Type", "application/xml");
        res.end(xml);
        return;
      }

      if (method === "HEAD") {
        res.statusCode = objects.has(url) ? 200 : 404;
        res.end();
        return;
      }
      if (method === "PUT") {
        objects.set(url, body);
        res.statusCode = 200;
        res.end();
        return;
      }
      if (method === "GET") {
        const existing = objects.get(url);
        if (!existing) {
          res.statusCode = 404;
          res.end("<Error><Code>NoSuchKey</Code></Error>");
          return;
        }
        res.statusCode = 200;
        res.end(existing);
        return;
      }
      if (method === "DELETE") {
        objects.delete(url);
        res.statusCode = 204;
        res.end();
        return;
      }
      res.statusCode = 405;
      res.end();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    server.close();
    throw new Error("목 S3 포트를 확인할 수 없습니다.");
  }

  return {
    endpoint: `http://127.0.0.1:${addr.port}`,
    objects,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe("S3SigV4Client", () => {
  const client = new S3SigV4Client();

  it("R2 엔드포인트는 path-style을 강제하고 끝의 /<bucket> 중복을 제거하며, S3는 virtual-host URL을 만든다", () => {
    const r2Url = client.buildObjectUrl(
      {
        driver: "r2",
        bucket: "sample-media",
        region: "auto",
        endpoint: "https://account123.r2.cloudflarestorage.com/sample-media/",
        accessKeyId: "AKIA_SAMPLE",
        secretAccessKey: "SECRET_SAMPLE",
        pathStyle: false,
      },
      "sha256/ab/cd/abcdef",
    );
    expect(r2Url.toString()).toBe(
      "https://account123.r2.cloudflarestorage.com/sample-media/sha256/ab/cd/abcdef",
    );

    const s3Url = client.buildObjectUrl(
      {
        driver: "s3",
        bucket: "sample-media",
        region: "ap-northeast-2",
        endpoint: "https://s3.ap-northeast-2.amazonaws.com",
        accessKeyId: "AKIA_SAMPLE",
        secretAccessKey: "SECRET_SAMPLE",
        pathStyle: false,
      },
      "sha256/ab/cd/abcdef",
    );
    expect(s3Url.toString()).toBe(
      "https://sample-media.s3.ap-northeast-2.amazonaws.com/sha256/ab/cd/abcdef",
    );
  });

  it("AWS SigV4 Authorization 헤더를 규격에 맞게 서명한다", () => {
    const url = new URL("https://example-bucket.s3.ap-northeast-2.amazonaws.com/sha256/aa/bb/test");
    const payloadSha = crypto.createHash("sha256").update("hello").digest("hex");
    const headers = client.signHeaders({
      method: "PUT",
      url,
      region: "ap-northeast-2",
      accessKeyId: "AKIA_TEST",
      secretAccessKey: "SECRET_TEST",
      payloadSha256: payloadSha,
      now: BASE_TIME,
    });

    expect(headers["x-amz-date"]).toBe("20261229T073000Z");
    expect(headers["x-amz-content-sha256"]).toBe(payloadSha);
    expect(headers.host).toBe("example-bucket.s3.ap-northeast-2.amazonaws.com");
    expect(headers.Authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIA_TEST\/20261229\/ap-northeast-2\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
    );
  });

  it("custom 드라이버에서도 클라우드 메타데이터 SSRF 주소를 차단한다", async () => {
    await expect(client.validateEndpoint("custom", "http://169.254.169.254/latest")).rejects.toThrow(
      /메타데이터/,
    );
    await expect(
      client.validateEndpoint("custom", "http://metadata.google.internal"),
    ).rejects.toThrow(/메타데이터/);
  });
});

describe("RoutingBlobStorage · StorageSettingsService 통합 (목 S3 서버)", () => {
  const tempDirs: string[] = [];
  const origBlobDir = process.env.FELLOW_BLOB_DIR;

  afterEach(async () => {
    if (origBlobDir === undefined) {
      delete process.env.FELLOW_BLOB_DIR;
    } else {
      process.env.FELLOW_BLOB_DIR = origBlobDir;
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("원격 PUT/중복 생략/GET과 기존 로컬 블롭 폴백, local_cas 전환 캐시 무효화를 검증한다", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "fellow-r2-test-"));
    tempDirs.push(tmpDir);
    process.env.FELLOW_BLOB_DIR = tmpDir;

    const mockS3 = await startMockS3Server();
    try {
      const env = getEnv();
      const masterSecret = env.FELLOW_SECRET_KEY ?? env.SESSION_SECRET;
      let storedSettings: WorkspaceStorageSettings | null = WorkspaceStorageSettings.reconstitute({
        id: 1,
        driver: "custom",
        bucket: "sample-bucket",
        region: "auto",
        endpoint: mockS3.endpoint,
        accessKeyId: "KEY_1",
        secretAccessKeyEncrypted: encryptSecret("SEC_1", masterSecret),
        publicCdnUrl: "",
        pathStyle: true,
        updatedByUserId: null,
        updatedAt: BASE_TIME,
      });

      const settingsRepo: StorageSettingsRepository = {
        findSingleton: async () => storedSettings,
        save: async (s) => {
          storedSettings = s;
        },
      };

      const localCas = new LocalCasBlobStorage();
      const s3Client = new S3SigV4Client();
      const routing = new RoutingBlobStorage(localCas, s3Client, settingsRepo, createFakeTx());

      // 1. 원격 저장 (HEAD 404 -> PUT 200)
      const buf = Buffer.from("hello-r2-blob", "utf8");
      const first = await routing.putBlob(buf);
      expect(first.storageDriver).toBe("s3");
      const expectedKey = `/sample-bucket/sha256/${first.sha256.slice(0, 2)}/${first.sha256.slice(2, 4)}/${first.sha256}`;
      expect(mockS3.objects.get(expectedKey)?.toString("utf8")).toBe("hello-r2-blob");
      expect(mockS3.requests[0]?.method).toBe("HEAD");
      expect(mockS3.requests[1]?.method).toBe("PUT");
      expect(mockS3.requests[1]?.auth).toMatch(/^AWS4-HMAC-SHA256 /);
      expect(mockS3.requests[1]?.sha256).toBe(first.sha256);

      // 2. 중복 업로드 시 HEAD 200 히트 후 PUT 생략
      const beforeCount = mockS3.requests.length;
      const second = await routing.putBlob(buf);
      expect(second.sha256).toBe(first.sha256);
      expect(mockS3.requests.slice(beforeCount).map((r) => r.method)).toEqual(["HEAD"]);

      // 3. 원격 조회
      const loadedRemote = await routing.getBlob(first.sha256);
      expect(loadedRemote?.toString("utf8")).toBe("hello-r2-blob");

      // 4. 원격에 없는 기존 로컬 CAS 블롭은 폴백으로 읽기 가능
      const legacyStored = await localCas.putBlob(Buffer.from("legacy-local-blob", "utf8"));
      const legacyLoaded = await routing.getBlob(legacyStored.sha256);
      expect(legacyLoaded?.toString("utf8")).toBe("legacy-local-blob");
      expect(await routing.hasBlob(legacyStored.sha256)).toBe(true);

      // 5. local_cas 전환 + invalidateCache() 후에는 원격 요청 없이 로컬에 저장
      storedSettings = WorkspaceStorageSettings.createDefault(BASE_TIME);
      routing.invalidateCache();
      const countBeforeLocal = mockS3.requests.length;
      const localOnly = await routing.putBlob(Buffer.from("local-only-after-switch", "utf8"));
      expect(localOnly.storageDriver).toBe("local_cas");
      expect(mockS3.requests.length).toBe(countBeforeLocal);
    } finally {
      await mockS3.close();
    }
  });

  it("testConnection은 서명된 PUT→GET→DELETE 왕복과 403/404/시크릿 누락 오류를 판별한다", async () => {
    const okServer = await startMockS3Server();
    const deniedServer = await startMockS3Server({
      statusOverride: { status: 403, code: "AccessDenied" },
    });
    const missingBucketServer = await startMockS3Server({
      statusOverride: { status: 404, code: "NoSuchBucket" },
    });
    try {
      const repo: StorageSettingsRepository = {
        findSingleton: async () => null,
        save: async () => {},
      };
      const service = new StorageSettingsService(
        createFakeTx(),
        new FixedClock(BASE_TIME),
        repo,
        new S3SigV4Client(),
      );

      const okRes = await service.testConnection({
        driver: "custom",
        bucket: "sample-bucket",
        region: "auto",
        endpoint: okServer.endpoint,
        accessKeyId: "AK_TEST",
        secretAccessKey: "SK_TEST",
        pathStyle: true,
      });
      expect(okRes.ok).toBe(true);
      expect(okServer.requests.map((r) => r.method)).toEqual(["PUT", "GET", "DELETE"]);
      expect(okServer.objects.size).toBe(0);

      const deniedRes = await service.testConnection({
        driver: "custom",
        bucket: "sample-bucket",
        endpoint: deniedServer.endpoint,
        accessKeyId: "AK_TEST",
        secretAccessKey: "SK_TEST",
      });
      expect(deniedRes.ok).toBe(false);
      expect(deniedRes.message).toContain("거부");

      const notFoundRes = await service.testConnection({
        driver: "custom",
        bucket: "missing-bucket",
        endpoint: missingBucketServer.endpoint,
        accessKeyId: "AK_TEST",
        secretAccessKey: "SK_TEST",
      });
      expect(notFoundRes.ok).toBe(false);
      expect(notFoundRes.message).toContain("버킷");

      const noSecretRes = await service.testConnection({
        driver: "custom",
        bucket: "sample-bucket",
        endpoint: okServer.endpoint,
        accessKeyId: "AK_TEST",
      });
      expect(noSecretRes.ok).toBe(false);
      expect(noSecretRes.message).toContain("Secret Access Key");
    } finally {
      await okServer.close();
      await deniedServer.close();
      await missingBucketServer.close();
    }
  });

  it("MediaBlobIngestor는 어댑터가 반환한 storageDriver('r2')를 블롭과 파생 변형에 기록한다", async () => {
    const store = new Map<string, Buffer>();
    const fakeStorage: BlobStoragePort = {
      async putBlob(buffer: Buffer) {
        const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
        store.set(sha256, Buffer.from(buffer));
        return { sha256, sizeBytes: buffer.length, storageDriver: "r2" };
      },
      async getBlob(sha256: string) {
        return store.get(sha256) ?? null;
      },
      async hasBlob(sha256: string) {
        return store.has(sha256);
      },
    };

    const blobs: StorageBlob[] = [];
    const variants: StorageBlobVariant[] = [];
    const attachments: StorageAttachment[] = [];
    const blobRepo: StorageBlobRepository = {
      findActiveBlobById: async (id) => blobs.find((b) => b.id === id) ?? null,
      findActiveBlobByChecksum: async (driver: StorageDriver, checksum: string) =>
        blobs.find((b) => b.storageDriver === driver && b.checksumSha256 === checksum) ?? null,
      saveBlob: async (b) => {
        blobs.push(b);
      },
      listVariantsByBlobId: async (id) => variants.filter((v) => v.blobId === id),
      findVariant: async (blobId, digest) =>
        variants.find((v) => v.blobId === blobId && v.variationDigest === digest) ?? null,
      saveVariant: async (v) => {
        variants.push(v);
      },
      saveAttachment: async (a) => {
        attachments.push(a);
      },
      listActiveAttachmentsByOwner: async () => attachments,
      hasActiveAttachmentForOwnerType: async () => true,
      softDeleteAttachmentsByOwner: async () => {},
    };

    const png = await sharp({
      create: { width: 800, height: 600, channels: 3, background: { r: 20, g: 80, b: 160 } },
    })
      .png()
      .toBuffer();

    const ingestor = new MediaBlobIngestor(
      fakeStorage,
      new SharpImageProcessor(),
      blobRepo,
      createFakeTx(),
      new FixedClock(BASE_TIME),
    );
    const result = await ingestor.ingest({
      buffer: png,
      fileName: "sample.png",
      mimeType: "image/png",
    });

    expect(result.storageDriver).toBe("r2");
    expect(blobs[0]?.storageDriver).toBe("r2");
    expect(variants.length).toBeGreaterThan(0);
    expect(variants.every((v) => v.storageDriver === "r2")).toBe(true);
  });
});
