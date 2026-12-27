import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Injectable } from "@nestjs/common";
import { getEnv } from "../../../shared/config/env";
import type { BlobStoragePort } from "../domain/blob-storage.port";
import type { StoredBlob } from "../storage.facade";

@Injectable()
export class LocalCasBlobStorage implements BlobStoragePort {
  private static readonly SHA256_REGEX = /^[0-9a-f]{64}$/;

  async putBlob(buffer: Buffer): Promise<StoredBlob> {
    const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
    const targetPath = this.resolveBlobPath(sha256);

    try {
      await fs.access(targetPath);
      return { sha256, sizeBytes: buffer.length };
    } catch {
      // 동일 해시 블롭이 없을 때만 디스크에 기록합니다.
    }

    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    // 동시 쓰기 손상을 막기 위해 임시 파일에 기록한 뒤 원자적으로 rename합니다.
    const tmpPath = `${targetPath}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(tmpPath, buffer);
    try {
      await fs.rename(tmpPath, targetPath);
    } catch (err) {
      await fs.unlink(tmpPath).catch((_ignored) => {
        // 경합으로 임시 파일이 이미 정리된 경우 무해하므로 무시합니다.
      });
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
        const exists = await this.hasBlob(sha256);
        if (!exists) throw err;
      }
    }

    return { sha256, sizeBytes: buffer.length };
  }

  async getBlob(sha256: string): Promise<Buffer | null> {
    const normalized = sha256.trim().toLowerCase();
    if (!LocalCasBlobStorage.SHA256_REGEX.test(normalized)) {
      return null;
    }
    try {
      return await fs.readFile(this.resolveBlobPath(normalized));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return null;
      }
      throw err;
    }
  }

  async hasBlob(sha256: string): Promise<boolean> {
    const normalized = sha256.trim().toLowerCase();
    if (!LocalCasBlobStorage.SHA256_REGEX.test(normalized)) {
      return false;
    }
    try {
      await fs.access(this.resolveBlobPath(normalized));
      return true;
    } catch {
      return false;
    }
  }

  private resolveBlobPath(sha256: string): string {
    const rootDir = path.resolve(getEnv().COWORK_BLOB_DIR);
    return path.join(rootDir, "sha256", sha256.slice(0, 2), sha256.slice(2, 4), sha256);
  }
}
