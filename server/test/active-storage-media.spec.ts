import crypto from "node:crypto";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { MediaBlobIngestor } from "../src/modules/storage/application/media-blob-ingestor";
import type { BlobStoragePort } from "../src/modules/storage/domain/blob-storage.port";
import { StorageAttachment } from "../src/modules/storage/domain/storage-attachment";
import { StorageBlob, type StorageDriver } from "../src/modules/storage/domain/storage-blob";
import type { StorageBlobRepository } from "../src/modules/storage/domain/storage-blob.repository";
import { StorageBlobVariant } from "../src/modules/storage/domain/storage-blob-variant";
import { SharpImageProcessor } from "../src/modules/storage/infrastructure/sharp-image.processor";
import type { TxManager } from "../src/shared/persistence/tx-manager";

function createFakeTx(): TxManager {
  return {
    inReadTx: async <T>(fn: () => Promise<T>) => fn(),
    inWriteTx: async <T>(fn: () => Promise<T>) => fn(),
    current: () => {
      throw new Error("인메모리 테스트에서 current()는 호출되지 않습니다.");
    },
  } as unknown as TxManager;
}

function createInMemoryBlobStorage(): BlobStoragePort {
  const store = new Map<string, Buffer>();
  return {
    async putBlob(buffer: Buffer) {
      const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
      store.set(sha256, Buffer.from(buffer));
      return { sha256, sizeBytes: buffer.length };
    },
    async getBlob(sha256: string) {
      return store.get(sha256) ?? null;
    },
    async hasBlob(sha256: string) {
      return store.has(sha256);
    },
  };
}

function createInMemoryBlobRepo(): StorageBlobRepository & {
  blobs: Map<string, StorageBlob>;
  variants: StorageBlobVariant[];
  attachments: StorageAttachment[];
} {
  const blobs = new Map<string, StorageBlob>();
  const variants: StorageBlobVariant[] = [];
  const attachments: StorageAttachment[] = [];

  return {
    blobs,
    variants,
    attachments,
    async findActiveBlobById(id: string) {
      const b = blobs.get(id);
      return b && b.deletedAt === null ? b : null;
    },
    async findActiveBlobByChecksum(driver: StorageDriver, checksum: string) {
      for (const b of blobs.values()) {
        if (b.deletedAt === null && b.storageDriver === driver && b.checksumSha256 === checksum) {
          return b;
        }
      }
      return null;
    },
    async saveBlob(blob: StorageBlob) {
      blobs.set(blob.id, blob);
    },
    async listVariantsByBlobId(blobId: string) {
      return variants.filter((v) => v.blobId === blobId);
    },
    async findVariant(blobId: string, variationDigest: string) {
      return (
        variants.find((v) => v.blobId === blobId && v.variationDigest === variationDigest) ?? null
      );
    },
    async saveVariant(variant: StorageBlobVariant) {
      const exists = variants.some(
        (v) => v.blobId === variant.blobId && v.variationDigest === variant.variationDigest,
      );
      if (!exists) variants.push(variant);
    },
    async saveAttachment(attachment: StorageAttachment) {
      attachments.push(attachment);
    },
    async listActiveAttachmentsByOwner(ownerType: string, ownerId: string, name?: string) {
      return attachments.filter(
        (a) =>
          a.deletedAt === null &&
          a.ownerType === ownerType &&
          a.ownerId === ownerId &&
          (!name || a.name === name),
      );
    },
    async hasActiveAttachmentForOwnerType(blobId: string, ownerType: string) {
      return attachments.some(
        (a) => a.deletedAt === null && a.blobId === blobId && a.ownerType === ownerType,
      );
    },
    async softDeleteAttachmentsByOwner(ownerType: string, ownerId: string, now: Date) {
      for (const a of attachments) {
        if (a.ownerType === ownerType && a.ownerId === ownerId && a.deletedAt === null) {
          a.softDelete(now);
        }
      }
    },
  };
}

describe("Active Storage 3계층 · Sharp 이미지 처리 파이프라인", () => {
  const processor = new SharpImageProcessor();

  it("고해상도 래스터 이미지에서 지배적 색상(#rrggbb)과 thumb_400/display_1280 WebP 변형을 생성한다", async () => {
    const pngBuffer = await sharp({
      create: {
        width: 1600,
        height: 900,
        channels: 3,
        background: { r: 63, g: 134, b: 198 },
      },
    })
      .png()
      .toBuffer();

    const result = await processor.process(pngBuffer, "image/png");
    expect(result).not.toBeNull();
    expect(result!.width).toBe(1600);
    expect(result!.height).toBe(900);
    expect(result!.dominantColor).toMatch(/^#[0-9a-f]{6}$/);
    const [r, g, b] = [
      parseInt(result!.dominantColor!.slice(1, 3), 16),
      parseInt(result!.dominantColor!.slice(3, 5), 16),
      parseInt(result!.dominantColor!.slice(5, 7), 16),
    ];
    expect(Math.abs(r - 63)).toBeLessThanOrEqual(12);
    expect(Math.abs(g - 134)).toBeLessThanOrEqual(12);
    expect(Math.abs(b - 198)).toBeLessThanOrEqual(12);

    const thumb = result!.variants.find((v) => v.variationDigest === "thumb_400.webp");
    const display = result!.variants.find((v) => v.variationDigest === "display_1280.webp");
    expect(thumb).toBeDefined();
    expect(thumb!.mimeType).toBe("image/webp");
    expect(thumb!.width).toBe(400);
    expect(thumb!.height).toBe(225);

    expect(display).toBeDefined();
    expect(display!.mimeType).toBe("image/webp");
    expect(display!.width).toBe(1280);
    expect(display!.height).toBe(720);
  });

  it("소형 이미지는 업스케일하지 않고 thumb_400.webp만 생성한다", async () => {
    const smallPng = await sharp({
      create: {
        width: 240,
        height: 180,
        channels: 4,
        background: { r: 224, g: 120, b: 92, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const result = await processor.process(smallPng, "image/png");
    expect(result).not.toBeNull();
    expect(result!.width).toBe(240);
    expect(result!.height).toBe(180);
    expect(result!.variants.map((v) => v.variationDigest)).toEqual(["thumb_400.webp"]);
    expect(result!.variants[0]!.width).toBe(240);
    expect(result!.variants[0]!.height).toBe(180);
  });

  it("SVG·문서 파일과 손상된 바이트는 예외를 던지지 않고 null을 반환한다", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(await processor.process(svg, "image/svg+xml")).toBeNull();
    expect(await processor.process(Buffer.from("%PDF-1.7"), "application/pdf")).toBeNull();
    expect(await processor.process(Buffer.from("not-a-real-png"), "image/png")).toBeNull();
  });

  it("StorageBlob은 16진 지배적 색상을 소문자로 정규화하고 잘못된 형식은 null로 처리한다", () => {
    const now = new Date("2026-12-20T00:00:00Z");
    const valid = StorageBlob.create({
      id: "00000000-0000-4000-8000-000000000001",
      storageDriver: "local_cas",
      storageKey: "a".repeat(64),
      checksumSha256: "A".repeat(64),
      fileName: "a/b\\photo.png",
      mimeType: "image/png",
      sizeBytes: 1234,
      dominantColor: "#3F86C6",
      now,
    });
    expect(valid.dominantColor).toBe("#3f86c6");
    expect(valid.fileName).toBe("a_b_photo.png");

    const invalid = StorageBlob.create({
      id: "00000000-0000-4000-8000-000000000002",
      storageDriver: "local_cas",
      storageKey: "b".repeat(64),
      checksumSha256: "b".repeat(64),
      fileName: "doc.png",
      mimeType: "image/png",
      sizeBytes: 100,
      dominantColor: "rgb(1,2,3)",
      now,
    });
    expect(invalid.dominantColor).toBeNull();
  });

  it("MediaBlobIngestor는 동일 파일 재업로드 시 storage_blobs를 중복 제거하고 파생 변형 재인코딩을 생략한다", async () => {
    const blobStorage = createInMemoryBlobStorage();
    const repo = createInMemoryBlobRepo();
    const spyProcess = vi.spyOn(processor, "process");
    const fixedClock = { now: () => new Date("2026-12-20T09:00:00Z") };

    const ingestor = new MediaBlobIngestor(
      blobStorage,
      processor,
      repo,
      createFakeTx(),
      fixedClock,
    );

    const pngBuffer = await sharp({
      create: {
        width: 800,
        height: 600,
        channels: 3,
        background: { r: 96, g: 165, b: 250 },
      },
    })
      .png()
      .toBuffer();

    const first = await ingestor.ingest({
      buffer: pngBuffer,
      fileName: "first.png",
      mimeType: "image/png",
      owner: { ownerType: "chat_attachment", ownerId: "00000000-0000-4000-8000-000000000101" },
    });
    const second = await ingestor.ingest({
      buffer: pngBuffer,
      fileName: "second.png",
      mimeType: "image/png",
      owner: { ownerType: "app_file", ownerId: "00000000-0000-4000-8000-000000000202" },
    });

    expect(first.blobId).toBe(second.blobId);
    expect(first.dominantColor).toMatch(/^#[0-9a-f]{6}$/);
    expect(first.variants).toContain("thumb_400.webp");
    expect(spyProcess).toHaveBeenCalledTimes(1);
    expect(repo.blobs.size).toBe(1);
    expect(repo.attachments.length).toBe(2);

    const thumbContent = await ingestor.readContent({
      blobId: first.blobId,
      variant: "thumb_400.webp",
    });
    expect(thumbContent).not.toBeNull();
    expect(thumbContent!.mimeType).toBe("image/webp");
    expect(thumbContent!.isVariant).toBe(true);
    expect(thumbContent!.etag).toMatch(/^"[0-9a-f]{64}"$/);

    // 없는 변형(display_1280.webp)을 요청하면 원본으로 안전하게 폴백한다.
    const fallbackContent = await ingestor.readContent({
      blobId: first.blobId,
      variant: "display_1280.webp",
    });
    expect(fallbackContent).not.toBeNull();
    expect(fallbackContent!.mimeType).toBe("image/png");
    expect(fallbackContent!.isVariant).toBe(false);

    spyProcess.mockRestore();
  });
});
