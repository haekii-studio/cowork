import crypto from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { FellowCliError } from "../core/errors.js";
import { getConfigDir } from "./profiles.js";

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

const TEXT_EXTENSIONS = new Set([
  "md",
  "mdx",
  "txt",
  "json",
  "yaml",
  "yml",
  "toml",
  "ini",
  "env",
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "py",
  "rb",
  "go",
  "rs",
  "java",
  "kt",
  "sh",
  "bash",
  "zsh",
  "ps1",
  "sql",
  "css",
  "scss",
  "html",
  "xml",
  "svg",
  "csv",
  "tsv",
  "graphql",
  "prisma",
  "mdc",
]);

const MIME_BY_EXT: Record<string, string> = {
  md: "text/markdown; charset=utf-8",
  mdx: "text/markdown; charset=utf-8",
  mdc: "text/markdown; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  json: "application/json; charset=utf-8",
  yaml: "application/yaml; charset=utf-8",
  yml: "application/yaml; charset=utf-8",
  toml: "text/plain; charset=utf-8",
  ts: "text/typescript; charset=utf-8",
  tsx: "text/typescript; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  cjs: "text/javascript; charset=utf-8",
  py: "text/x-python; charset=utf-8",
  sh: "text/x-shellscript; charset=utf-8",
  bash: "text/x-shellscript; charset=utf-8",
  ps1: "text/plain; charset=utf-8",
  sql: "application/sql; charset=utf-8",
  css: "text/css; charset=utf-8",
  html: "text/html; charset=utf-8",
  xml: "application/xml; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  ico: "image/x-icon",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  hwpx: "application/hwp+zip",
  hwp: "application/x-hwp",
  zip: "application/zip",
  woff2: "font/woff2",
  ttf: "font/ttf",
};

export interface CachedBlobResult {
  sha256: string;
  path: string;
  sizeBytes: number;
}

export function getCacheDir(): string {
  return path.join(getConfigDir(), "cache", "sha256");
}

export function sha256Hex(input: Buffer | string): string {
  const hash = crypto.createHash("sha256");
  if (typeof input === "string") {
    hash.update(input.replace(/\r\n/g, "\n"), "utf8");
  } else {
    hash.update(input);
  }
  return hash.digest("hex");
}

function cacheBlobPath(sha256: string): string {
  return path.join(getCacheDir(), sha256.slice(0, 2), sha256);
}

/**
 * SHA-256 내용 주소 캐시(`~/.fellow/cache/sha256/<prefix>/<sha256>`)에 불변 블롭을 원자적으로 저장합니다.
 */
export function putCacheBlob(buffer: Buffer): CachedBlobResult {
  const sha256 = sha256Hex(buffer);
  const blobPath = cacheBlobPath(sha256);
  if (existsSync(blobPath)) {
    return { sha256, path: blobPath, sizeBytes: buffer.length };
  }

  mkdirSync(path.dirname(blobPath), { recursive: true, mode: 0o700 });
  const tmpPath = `${blobPath}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  writeFileSync(tmpPath, buffer);
  renameSync(tmpPath, blobPath);
  return { sha256, path: blobPath, sizeBytes: buffer.length };
}

export function getCacheBlob(sha256: string): Buffer | null {
  const normalized = sha256.trim().toLowerCase().replace(/^sha256:/, "");
  if (!SHA256_HEX_RE.test(normalized)) {
    return null;
  }
  const blobPath = cacheBlobPath(normalized);
  if (!existsSync(blobPath)) {
    return null;
  }
  return readFileSync(blobPath);
}

/**
 * 서버 `context-delivery.policy.ts`의 `computeAggregateContentHash`와 바이트 단위로 동일한 해시를 계산합니다.
 */
export function computeAggregateContentHash(
  contentBody: string | null,
  files: ReadonlyArray<{
    relPath: string;
    contentHash: string;
    executable?: boolean;
  }>,
): string {
  const normalizedBody = (contentBody ?? "").replace(/\r\n/g, "\n");
  const bodyHash = sha256Hex(normalizedBody);
  const sortedFiles = [...files]
    .map((f) => ({
      relPath: f.relPath.replace(/\\/g, "/").replace(/^\/+/, ""),
      sha256: f.contentHash.replace(/^sha256:/i, ""),
      executable: Boolean(f.executable),
    }))
    .sort((a, b) => a.relPath.localeCompare(b.relPath));

  return `sha256:${sha256Hex(JSON.stringify({ bodyHash, files: sortedFiles }))}`;
}

/**
 * 배치 경로가 프로젝트 루트를 탈출하지 못하도록 POSIX 정규화 및 예약 경로를 검증합니다.
 */
export function assertSafeRelativePath(rawPath: string): string {
  const replaced = rawPath.trim().replace(/\\/g, "/");
  if (!replaced || replaced.length > 240 || replaced.includes("\0")) {
    throw new FellowCliError(
      "E_VALIDATION_FAILED",
      `유효하지 않은 상대 경로입니다: '${rawPath}'`,
    );
  }
  if (replaced.startsWith("/") || /^[a-zA-Z]:/.test(replaced)) {
    throw new FellowCliError(
      "E_VALIDATION_FAILED",
      `절대 경로는 허용되지 않습니다: '${rawPath}'`,
    );
  }

  const normalized = replaced.replace(/\/+/g, "/").replace(/\/+$/, "");
  const segments = normalized.split("/");
  for (const seg of segments) {
    if (!seg || seg === "." || seg === "..") {
      throw new FellowCliError(
        "E_VALIDATION_FAILED",
        `상위 경로(..) 또는 빈 세그먼트는 허용되지 않습니다: '${rawPath}'`,
      );
    }
  }
  if (segments[0]?.toLowerCase() === ".git") {
    throw new FellowCliError(
      "E_VALIDATION_FAILED",
      `.git 내부 경로는 허용되지 않습니다: '${rawPath}'`,
    );
  }
  return normalized;
}

export function inferMimeType(relPath: string): string {
  const dotIdx = relPath.lastIndexOf(".");
  const ext = dotIdx >= 0 ? relPath.slice(dotIdx + 1).toLowerCase() : "";
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

export function isLikelyBinaryFile(relPath: string, buffer?: Buffer): boolean {
  const dotIdx = relPath.lastIndexOf(".");
  const ext = dotIdx >= 0 ? relPath.slice(dotIdx + 1).toLowerCase() : "";
  if (ext && TEXT_EXTENSIONS.has(ext)) {
    return false;
  }
  if (buffer) {
    const sampleLen = Math.min(buffer.length, 4096);
    for (let i = 0; i < sampleLen; i += 1) {
      if (buffer[i] === 0) {
        return true;
      }
    }
  }
  const mime = inferMimeType(relPath);
  if (
    mime.startsWith("text/") ||
    mime.includes("json") ||
    mime.includes("yaml") ||
    mime.includes("xml") ||
    mime.includes("svg") ||
    mime.includes("sql")
  ) {
    return false;
  }
  return mime !== "application/octet-stream";
}
