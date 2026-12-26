import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { Injectable } from "@nestjs/common";
import { getEnv } from "../../../shared/config/env";
import {
  assertPublicHttpTarget,
  parseAndValidatePublicUrl,
} from "../../../shared/security/ssrf-guard";
import type {
  FetchedSkillBundle,
  GitFeedFetcher,
  GitFeedFetchResult,
} from "../domain/feed-source/git-feed.fetcher";

@Injectable()
export class GitFeedFetcherImpl implements GitFeedFetcher {
  private static readonly execFileAsync = promisify(execFile);

  async fetchSkills(params: {
    sourceSlug: string;
    repoUrl: string;
    gitRef: string;
    paths: ReadonlyArray<string>;
  }): Promise<GitFeedFetchResult> {
    const safeUrl = parseAndValidatePublicUrl(params.repoUrl);
    await assertPublicHttpTarget(safeUrl);

    const gitRef = params.gitRef.trim();
    if (!gitRef || gitRef.startsWith("-")) {
      throw new Error("유효하지 않은 Git 브랜치/태그 이름입니다.");
    }

    const workdirRoot = path.resolve(getEnv().COWORK_SYNC_WORKDIR);
    fs.mkdirSync(workdirRoot, { recursive: true });
    const safeSlug = params.sourceSlug.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 64);
    const targetDir = path.join(workdirRoot, `${safeSlug}-${Date.now()}`);
    const targetDirWithSep = targetDir.endsWith(path.sep) ? targetDir : `${targetDir}${path.sep}`;

    try {
      await GitFeedFetcherImpl.execFileAsync(
        "git",
        ["clone", "--depth", "1", "--branch", gitRef, "--", safeUrl.toString(), targetDir],
        { timeout: 60_000 },
      );

      const { stdout: shaOut } = await GitFeedFetcherImpl.execFileAsync(
        "git",
        ["rev-parse", "HEAD"],
        {
          cwd: targetDir,
          timeout: 10_000,
        },
      );
      const commitSha = shaOut.trim();
      const skills: FetchedSkillBundle[] = [];
      const seenSlugs = new Set<string>();

      for (const relBase of params.paths) {
        const searchRoot = path.resolve(targetDir, relBase);
        if (
          (searchRoot !== targetDir && !searchRoot.startsWith(targetDirWithSep)) ||
          !fs.existsSync(searchRoot)
        ) {
          continue;
        }

        const directSkillMd = path.join(searchRoot, "SKILL.md");
        const candidateDirs: Array<{ slug: string; dir: string }> = [];

        if (fs.existsSync(directSkillMd)) {
          candidateDirs.push({ slug: path.basename(searchRoot), dir: searchRoot });
        } else {
          for (const entry of fs.readdirSync(searchRoot, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue;
            const candidate = path.join(searchRoot, entry.name);
            if (fs.existsSync(path.join(candidate, "SKILL.md"))) {
              candidateDirs.push({ slug: entry.name, dir: candidate });
            }
          }
        }

        for (const item of candidateDirs) {
          if (seenSlugs.has(item.slug)) continue;
          seenSlugs.add(item.slug);
          const rawSkillMd = fs.readFileSync(path.join(item.dir, "SKILL.md"), "utf8");
          const relFiles = GitFeedFetcherImpl.listFilesRecursive(item.dir).filter(
            (rel) => rel !== "SKILL.md" && rel !== ".source-meta.json",
          );
          const files = relFiles
            .filter((rel) => /\.(md|txt|json|yaml|yml)$/i.test(rel))
            .map((rel) => ({
              relPath: rel,
              content: fs.readFileSync(path.join(item.dir, rel), "utf8"),
            }));

          skills.push({ slug: item.slug, rawSkillMd, files });
        }
      }

      return { commitSha, skills };
    } finally {
      fs.rmSync(targetDir, { recursive: true, force: true });
    }
  }

  private static listFilesRecursive(baseDir: string, currentDir = baseDir): string[] {
    const results: string[] = [];
    if (!fs.existsSync(currentDir)) return results;

    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const full = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        results.push(...GitFeedFetcherImpl.listFilesRecursive(baseDir, full));
      } else if (entry.isFile()) {
        results.push(path.relative(baseDir, full).split(path.sep).join("/"));
      }
    }
    return results.sort();
  }
}
