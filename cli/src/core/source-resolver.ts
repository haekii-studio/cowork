import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { globSync } from "tinyglobby";
import type { FellowConfig } from "./config.js";
import { normalizePosixPath, runGit } from "../infra/git.js";

export interface ResolvedPack {
  ref: string;
  sourceId: string;
  packName: string;
  rootDir: string;
  flowPath: string;
  guidesDir: string;
  templatesDir: string;
  isLocalOverride?: boolean;
}

export interface ResolvePackOptions {
  packRef?: string;
  cacheDir?: string;
  offline?: boolean;
}

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
// src/core/* 또는 dist/core/* 모두 패키지 루트(cli/)에서 2단계 아래에 위치한다.
const PACKAGE_ROOT = path.resolve(THIS_DIR, "..", "..");

function getCacheRoot(cacheDir?: string): string {
  return (
    cacheDir ??
    process.env.FELLOW_CACHE_DIR ??
    path.join(os.homedir(), ".fellow", "cache")
  );
}

function buildResolvedPack(
  ref: string,
  sourceId: string,
  packName: string,
  rootDir: string,
  isLocalOverride?: boolean,
): ResolvedPack {
  const flowPath = path.join(rootDir, "flow.yml");
  if (!fs.existsSync(flowPath)) {
    throw new Error(`팩에 flow.yml이 없습니다 (${ref}): ${flowPath}`);
  }
  const resolved: ResolvedPack = {
    ref,
    sourceId,
    packName,
    rootDir,
    flowPath,
    guidesDir: path.join(rootDir, "guides"),
    templatesDir: path.join(rootDir, "templates"),
  };
  if (isLocalOverride) {
    resolved.isLocalOverride = true;
  }
  return resolved;
}

function sanitizeCacheKey(repo: string, gitRef?: string): string {
  const raw = `${repo}@${gitRef ?? "HEAD"}`;
  const slug = raw
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
  const hash = crypto.createHash("sha256").update(raw).digest("hex").slice(0, 12);
  return `${slug || "source"}-${hash}`;
}

function splitRemoteUrlAndRef(spec: string): { repoUrl: string; gitRef?: string } {
  // git@host:owner/repo.git@ref 형식에서 마지막 `@`가 `git@`보다 뒤에 있으면 ref로 분리한다.
  const atIndex = spec.lastIndexOf("@");
  if (atIndex > 0) {
    const before = spec.slice(0, atIndex);
    const after = spec.slice(atIndex + 1);
    const isGitUserPrefix = spec.startsWith("git@") && atIndex === 3;
    const isSshUserPrefix =
      before.endsWith("://git") ||
      before.endsWith("://") ||
      after.includes(":");
    if (!isGitUserPrefix && !isSshUserPrefix && after.length > 0) {
      return { repoUrl: before, gitRef: after };
    }
  }
  return { repoUrl: spec };
}

function ensureGitRepoCached(
  repoUrl: string,
  gitRef: string | undefined,
  opts?: { cacheDir?: string; offline?: boolean },
): string {
  const cacheRoot = getCacheRoot(opts?.cacheDir);
  const targetDir = path.join(cacheRoot, sanitizeCacheKey(repoUrl, gitRef));
  const gitDir = path.join(targetDir, ".git");
  const isCached = fs.existsSync(gitDir);

  if (isCached && opts?.offline) {
    return targetDir;
  }

  if (!isCached && opts?.offline) {
    throw new Error(
      `오프라인 모드에서 캐시된 Git 소스를 찾을 수 없습니다: ${repoUrl}${gitRef ? `@${gitRef}` : ""}`,
    );
  }

  fs.mkdirSync(cacheRoot, { recursive: true });

  if (!isCached) {
    fs.mkdirSync(targetDir, { recursive: true });
    if (gitRef) {
      const initRes = runGit(["init"], targetDir);
      if (initRes.status !== 0) {
        throw new Error(`git init 실패: ${initRes.stderr.trim()}`);
      }
      const remoteRes = runGit(["remote", "add", "origin", repoUrl], targetDir);
      if (remoteRes.status !== 0) {
        throw new Error(`git remote add 실패: ${remoteRes.stderr.trim()}`);
      }
      const fetchRes = runGit(
        ["fetch", "--depth", "1", "origin", gitRef],
        targetDir,
      );
      if (fetchRes.status !== 0) {
        fs.rmSync(targetDir, { recursive: true, force: true });
        throw new Error(
          `Git 소스 fetch 실패 (${repoUrl}@${gitRef}): ${fetchRes.stderr.trim()}`,
        );
      }
      const checkoutRes = runGit(["checkout", "--force", "FETCH_HEAD"], targetDir);
      if (checkoutRes.status !== 0) {
        fs.rmSync(targetDir, { recursive: true, force: true });
        throw new Error(`git checkout 실패: ${checkoutRes.stderr.trim()}`);
      }
    } else {
      const cloneRes = runGit(["clone", "--depth", "1", repoUrl, targetDir], cacheRoot);
      if (cloneRes.status !== 0) {
        fs.rmSync(targetDir, { recursive: true, force: true });
        throw new Error(`Git 소스 clone 실패 (${repoUrl}): ${cloneRes.stderr.trim()}`);
      }
    }
    return targetDir;
  }

  // 이미 캐시되어 있고 온라인이면 최신 커밋으로 shallow 갱신 시도(실패 시 기존 캐시 사용)
  const fetchArgs = gitRef
    ? ["fetch", "--depth", "1", "origin", gitRef]
    : ["fetch", "--depth", "1", "origin"];
  const refreshRes = runGit(fetchArgs, targetDir);
  if (refreshRes.status === 0) {
    runGit(["checkout", "--force", "FETCH_HEAD"], targetDir);
  }
  return targetDir;
}

function findPackRootInRepo(repoDir: string, packName?: string): { rootDir: string; resolvedName: string } {
  if (packName) {
    const candidateA = path.join(repoDir, "packs", packName);
    if (fs.existsSync(path.join(candidateA, "flow.yml"))) {
      return { rootDir: candidateA, resolvedName: packName };
    }
    const candidateB = path.join(repoDir, packName);
    if (fs.existsSync(path.join(candidateB, "flow.yml"))) {
      return { rootDir: candidateB, resolvedName: packName };
    }
  }
  if (fs.existsSync(path.join(repoDir, "flow.yml"))) {
    return {
      rootDir: repoDir,
      resolvedName: packName ?? path.basename(repoDir),
    };
  }
  throw new Error(
    `저장소에서 팩(flow.yml)을 찾을 수 없습니다: ${repoDir}${packName ? ` (pack: ${packName})` : ""}`,
  );
}

/**
 * 단일 팩 참조(`builtin:*`, `local:*`, `github:*`, `https://*`, `ssh://*`, `git@*`, `<sourceId>:<packName>`)를 해석한다.
 */
export function resolveSinglePack(
  repoRoot: string,
  config: FellowConfig,
  packRef: string,
  opts?: { cacheDir?: string; offline?: boolean },
): ResolvedPack {
  // 1) 내장 팩
  if (packRef.startsWith("builtin:")) {
    const packName = packRef.slice("builtin:".length).trim();
    if (!packName) {
      throw new Error(`유효하지 않은 내장 팩 참조입니다: ${packRef}`);
    }
    const packDir = path.join(PACKAGE_ROOT, "packs", packName);
    if (!fs.existsSync(packDir)) {
      throw new Error(`내장 팩을 찾을 수 없습니다: ${packRef} (${packDir})`);
    }
    return buildResolvedPack(packRef, "builtin", packName, packDir, false);
  }

  // 2) 로컬 경로 팩
  if (packRef.startsWith("local:")) {
    const rawPath = packRef.slice("local:".length).trim();
    if (!rawPath) {
      throw new Error(`유효하지 않은 로컬 팩 참조입니다: ${packRef}`);
    }
    const absPath = path.isAbsolute(rawPath)
      ? path.resolve(rawPath)
      : path.resolve(repoRoot, rawPath);
    if (!fs.existsSync(absPath)) {
      throw new Error(`로컬 팩 경로가 존재하지 않습니다: ${absPath}`);
    }
    return buildResolvedPack(
      packRef,
      "local",
      path.basename(absPath),
      absPath,
      true,
    );
  }

  // 3) GitHub 단축 표기 (`github:owner/repo@ref`)
  if (packRef.startsWith("github:")) {
    const body = packRef.slice("github:".length).trim();
    const { repoUrl: slugAndSub, gitRef } = splitRemoteUrlAndRef(body);
    const segments = slugAndSub.split("/").filter(Boolean);
    if (segments.length < 2) {
      throw new Error(`유효하지 않은 github 팩 참조입니다: ${packRef}`);
    }
    const owner = segments[0];
    const repo = segments[1]!.replace(/\.git$/, "");
    const subPath = segments.slice(2).join("/");
    const repoUrl = `https://github.com/${owner}/${repo}.git`;
    const cachedDir = ensureGitRepoCached(repoUrl, gitRef, opts);
    const targetDir = subPath ? path.join(cachedDir, subPath) : cachedDir;
    const { rootDir, resolvedName } = findPackRootInRepo(targetDir, subPath ? path.basename(subPath) : repo);
    return buildResolvedPack(packRef, `github:${owner}/${repo}`, resolvedName, rootDir, false);
  }

  // 4) 원격 Git URL (`https://`, `ssh://`, `git@`)
  if (
    packRef.startsWith("https://") ||
    packRef.startsWith("ssh://") ||
    packRef.startsWith("git@")
  ) {
    const { repoUrl, gitRef } = splitRemoteUrlAndRef(packRef);
    const cachedDir = ensureGitRepoCached(repoUrl, gitRef, opts);
    const repoName = path.basename(repoUrl.replace(/\.git$/, ""));
    const { rootDir, resolvedName } = findPackRootInRepo(cachedDir, repoName);
    return buildResolvedPack(packRef, repoUrl, resolvedName, rootDir, false);
  }

  // 5) config.sources 에 등록된 별칭 (`<sourceId>:<packName>`)
  const colonIdx = packRef.indexOf(":");
  if (colonIdx > 0) {
    const sourceId = packRef.slice(0, colonIdx);
    const packName = packRef.slice(colonIdx + 1);
    const source = config.sources.find((s) => s.id === sourceId);
    if (source) {
      if (source.repo.startsWith("local:")) {
        const rawPath = source.repo.slice("local:".length).trim();
        const baseDir = path.isAbsolute(rawPath)
          ? path.resolve(rawPath)
          : path.resolve(repoRoot, rawPath);
        const { rootDir, resolvedName } = findPackRootInRepo(baseDir, packName);
        return buildResolvedPack(packRef, source.id, resolvedName, rootDir, true);
      }

      const repoUrl = source.repo.startsWith("github:")
        ? `https://github.com/${source.repo.slice("github:".length).replace(/\.git$/, "")}.git`
        : source.repo;
      const cachedDir = ensureGitRepoCached(repoUrl, source.ref, opts);
      const { rootDir, resolvedName } = findPackRootInRepo(cachedDir, packName);
      return buildResolvedPack(packRef, source.id, resolvedName, rootDir, false);
    }
  }

  throw new Error(`지원하지 않는 팩 참조 형식입니다: ${packRef}`);
}

/**
 * `config.uses` 및 선택적 `opts.packRef`의 팩 목록을 해석한다.
 */
export function resolvePacks(
  repoRoot: string,
  config: FellowConfig,
  opts?: ResolvePackOptions,
): ResolvedPack[] {
  const refs = [...config.uses];
  if (opts?.packRef && !refs.includes(opts.packRef)) {
    refs.push(opts.packRef);
  }

  const seenDirs = new Set<string>();
  const resolved: ResolvedPack[] = [];
  for (const ref of refs) {
    const pack = resolveSinglePack(repoRoot, config, ref, opts);
    if (!seenDirs.has(pack.rootDir)) {
      seenDirs.add(pack.rootDir);
      resolved.push(pack);
    }
  }
  return resolved;
}

/**
 * `config.localOverrides` 글롭 패턴을 해석해 저장소 상대 POSIX 경로 목록을 반환한다.
 */
export function resolveOverrideFiles(
  repoRoot: string,
  config: FellowConfig,
): string[] {
  const patterns = config.localOverrides ?? [];
  if (patterns.length === 0) {
    return [];
  }

  const matches = globSync(patterns, {
    cwd: repoRoot,
    onlyFiles: true,
    expandDirectories: false,
  });

  const unique = new Set(matches.map(normalizePosixPath));
  return Array.from(unique).sort();
}
