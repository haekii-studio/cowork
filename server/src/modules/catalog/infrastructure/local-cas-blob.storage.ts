import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Injectable } from "@nestjs/common";
import { getEnv } from "../../../shared/config/env";
import type {
  ArtifactBlobStoragePort,
  StoredArtifactBlob,
} from "../domain/storage/artifact-blob-storage.port";

@Injectable()
export class LocalCasBlobStorage implements ArtifactBlobStoragePort {
  private static readonly SHA256_REGEX = /^[0-9a-f]{64}$/;

  async putBlob(buffer: Buffer): Promise<StoredArtifactBlob> {
    const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
    const targetPath = this.resolveBlobPath(sha256);

    try {
      await fs.access(targetPath);
      return { sha256, sizeBytes: buffer.length };
    } catch {
      // 동일 SHA-256 블롭이 없는 경우에만 디스크에 기록한다.
    }

    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    // 동시 요청에서 부분 쓰기를 방지하기 위해 임시 파일에 쓴 뒤 원자적으로 rename한다.
    const tmpPath = `${targetPath}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(tmpPath, buffer);
    try {
      await fs.rename(tmpPath, targetPath);
    } catch (err) {
      await fs.unlink(tmpPath).catch((_ignored) => {
        // rename 경쟁으로 임시 파일 정리에 실패해도 기존 완료 블롭이 존재하면 무해하므로 무시한다.
      });
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
        // Windows rename 덮어쓰기 경합 시 이미 목적 파일이 생겼으면 성공으로 간주한다.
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
    const targetPath = this.resolveBlobPath(normalized);
    try {
      return await fs.readFile(targetPath);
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
    const rootDir = path.resolve(getEnv().FELLOW_BLOB_DIR);
    return path.join(rootDir, "sha256", sha256.slice(0, 2), sha256.slice(2, 4), sha256);
  }
}
