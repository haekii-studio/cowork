import fs from "node:fs";
import path from "node:path";
import type { FellowConfig } from "./config.js";
import type { FlowStateDef } from "./flow-schema.js";
import { resolveOverrideFiles, type ResolvedPack } from "./source-resolver.js";
import { getChangedFiles, normalizePosixPath } from "../infra/git.js";

export interface InjectedGuide {
  source: string;
  file: string;
  content: string;
  reason: string;
  isOverride?: boolean;
}

export interface CollectGuidesOptions {
  changedFiles?: string[];
  extraPacks?: ResolvedPack[];
}

/**
 * 간단한 POSIX 글롭 패턴(`**`, `*`, `?`)을 정규식으로 변환한다.
 */
function globToRegExp(pattern: string): RegExp {
  const normalized = normalizePosixPath(pattern);
  let regexStr = "^";
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]!;
    if (ch === "*") {
      if (normalized[i + 1] === "*") {
        if (normalized[i + 2] === "/") {
          regexStr += "(?:.*/)?";
          i += 2;
        } else {
          regexStr += ".*";
          i += 1;
        }
      } else {
        regexStr += "[^/]*";
      }
    } else if (ch === "?") {
      regexStr += "[^/]";
    } else {
      regexStr += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  regexStr += "$";
  return new RegExp(regexStr);
}

function findMatchingChangedFiles(
  changedFiles: string[],
  patterns: string[],
): string[] {
  const regexes = patterns.map(globToRegExp);
  return changedFiles.filter((file) => regexes.some((rx) => rx.test(file)));
}

function readGuideFromPack(pack: ResolvedPack, guideFile: string): string | null {
  const normalized = normalizePosixPath(guideFile);
  const directPath = path.resolve(pack.rootDir, normalized);
  if (fs.existsSync(directPath) && fs.statSync(directPath).isFile()) {
    return fs.readFileSync(directPath, "utf8");
  }
  const inGuidesDir = path.resolve(pack.guidesDir, path.basename(normalized));
  if (fs.existsSync(inGuidesDir) && fs.statSync(inGuidesDir).isFile()) {
    return fs.readFileSync(inGuidesDir, "utf8");
  }
  return null;
}

/**
 * 현재 상태의 가이드와 변경 파일 조건(`whenChanged`), 다중 소스 우선순위,
 * 저장소 `localOverrides`를 조합해 주입할 가이드 목록을 반환한다.
 *
 * 우선순위: 기본/공개 팩 < 이후(extraPacks) 소스 팩 < 저장소 localOverrides
 */
export function collectGuidesForState(
  repoRoot: string,
  pack: ResolvedPack,
  stateDef: FlowStateDef,
  config: FellowConfig,
  opts: CollectGuidesOptions = {},
): InjectedGuide[] {
  const changedFiles = opts.changedFiles ?? getChangedFiles(repoRoot);
  const guidesByKey = new Map<string, InjectedGuide>();

  const stateGuides = stateDef.guides ?? [];
  for (const entry of stateGuides) {
    const file = normalizePosixPath(typeof entry === "string" ? entry : entry.file);
    const whenChanged = typeof entry === "string" ? undefined : entry.whenChanged;

    let reason = "state";
    if (whenChanged && whenChanged.length > 0) {
      const matched = findMatchingChangedFiles(changedFiles, whenChanged);
      if (matched.length === 0) continue;
      reason = `whenChanged: ${whenChanged.join(", ")} (matched ${matched.slice(0, 3).join(", ")})`;
    }

    const baseKey = path.basename(file);
    const baseContent = readGuideFromPack(pack, file);
    if (baseContent !== null) {
      guidesByKey.set(baseKey, {
        source: pack.ref,
        file,
        content: baseContent,
        reason,
        ...(pack.isLocalOverride ? { isOverride: true } : {}),
      });
    }

    // 다중 소스 우선순위: 뒤에 오는 팩에 같은 파일(또는 basename)이 있으면 덮어쓴다.
    for (const extra of opts.extraPacks ?? []) {
      const overrideContent = readGuideFromPack(extra, file);
      if (overrideContent !== null) {
        guidesByKey.set(baseKey, {
          source: extra.ref,
          file,
          content: overrideContent,
          reason: `${reason} (overridden by ${extra.ref})`,
          isOverride: true,
        });
      }
    }
  }

  // 저장소 localOverrides는 항상 최우선이다.
  const overrideFiles = resolveOverrideFiles(repoRoot, config);
  for (const relPath of overrideFiles) {
    const absPath = path.resolve(repoRoot, relPath);
    if (!fs.existsSync(absPath)) continue;
    const content = fs.readFileSync(absPath, "utf8");
    const baseKey = path.basename(relPath);
    const existed = guidesByKey.has(baseKey);
    guidesByKey.set(baseKey, {
      source: "localOverrides",
      file: relPath,
      content,
      reason: existed
        ? "project localOverrides (replaces pack guide)"
        : "project localOverrides",
      isOverride: true,
    });
  }

  return Array.from(guidesByKey.values());
}
