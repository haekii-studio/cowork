import { spawnSync } from "node:child_process";
import path from "node:path";

export interface GitResult {
  status: number;
  stdout: string;
  stderr: string;
}

/**
 * 경로 구분자를 POSIX `/` 형식으로 정규화한다.
 */
export function normalizePosixPath(filePath: string): string {
  return filePath.replace(/\\/g, "/").replace(/^\.\//, "");
}

/**
 * 셸을 거치지 않고 git 명령을 실행한다.
 */
export function runGit(args: string[], cwd: string): GitResult {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    shell: false,
    windowsHide: true,
    maxBuffer: 10 * 1024 * 1024,
  });

  if (result.error) {
    return {
      status: 1,
      stdout: result.stdout ?? "",
      stderr: result.error.message,
    };
  }

  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

/**
 * 현재 디렉터리 또는 지정 경로가 속한 Git 저장소 루트를 반환한다.
 */
export function findRepoRoot(cwd: string = process.cwd()): string {
  const res = runGit(["rev-parse", "--show-toplevel"], cwd);
  if (res.status !== 0 || !res.stdout.trim()) {
    const detail = res.stderr.trim();
    throw new Error(
      `Git 저장소 내부가 아닙니다 (${cwd})${detail ? `: ${detail}` : ""}`,
    );
  }
  return path.resolve(res.stdout.trim());
}

/**
 * HEAD 커밋이 존재하는지 확인한다.
 */
function hasHeadCommit(repoRoot: string): boolean {
  const res = runGit(["rev-parse", "--verify", "HEAD"], repoRoot);
  return res.status === 0;
}

/**
 * staged + unstaged + untracked 변경 파일 목록을 POSIX 경로로 반환한다.
 */
export function getChangedFiles(repoRoot: string): string[] {
  const res = runGit(
    ["status", "--porcelain=v1", "-uall", "-z"],
    repoRoot,
  );
  if (res.status !== 0) {
    return [];
  }

  const entries = res.stdout.split("\0");
  const files = new Set<string>();

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry || entry.length < 4) continue;

    const statusX = entry[0] ?? " ";
    const statusY = entry[1] ?? " ";
    const filePath = entry.slice(3);
    if (filePath) {
      files.add(normalizePosixPath(filePath));
    }

    // rename/copy (-z 포맷)에서는 다음 토큰이 원본 경로다.
    if (
      statusX === "R" ||
      statusX === "C" ||
      statusY === "R" ||
      statusY === "C"
    ) {
      const origPath = entries[i + 1];
      if (origPath) {
        files.add(normalizePosixPath(origPath));
      }
      i += 1;
    }
  }

  return Array.from(files).sort();
}

/**
 * HEAD에 이미 커밋되어 있던 추적 파일 중 수정·삭제·이름 변경된 경로를 반환한다.
 * 새로 추가된(untracked 또는 staged `A`) 파일은 제외한다.
 */
export function getModifiedCommittedFiles(repoRoot: string): string[] {
  if (!hasHeadCommit(repoRoot)) {
    return [];
  }

  const res = runGit(["diff", "--name-status", "-z", "HEAD"], repoRoot);
  if (res.status !== 0) {
    return [];
  }

  const tokens = res.stdout.split("\0");
  const modified = new Set<string>();

  for (let i = 0; i < tokens.length; i++) {
    const statusToken = tokens[i];
    if (!statusToken) continue;

    const code = statusToken[0];
    if (code === "R" || code === "C") {
      const oldPath = tokens[i + 1];
      const newPath = tokens[i + 2];
      // 이름 변경/복사 시 원본 커밋 파일이 변경된 것으로 간주한다.
      if (code === "R" && oldPath) {
        modified.add(normalizePosixPath(oldPath));
      } else if (code === "C" && oldPath && newPath && oldPath === newPath) {
        modified.add(normalizePosixPath(oldPath));
      }
      i += 2;
      continue;
    }

    const filePath = tokens[i + 1];
    i += 1;
    if (!filePath) continue;

    if (code === "M" || code === "D" || code === "T") {
      modified.add(normalizePosixPath(filePath));
    }
  }

  return Array.from(modified).sort();
}
