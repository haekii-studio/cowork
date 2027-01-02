import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { GuardDef } from "./flow-schema.js";
import type { ResolvedPack } from "./source-resolver.js";
import {
  getChangedFiles,
  getModifiedCommittedFiles,
  normalizePosixPath,
} from "../infra/git.js";

export interface GuardResult {
  id: string;
  type: string;
  passed: boolean;
  message: string;
  guideOnFail?: string;
}

export interface GuardContext {
  evidence?: Record<string, unknown>;
  changedFiles?: string[];
  pack?: ResolvedPack;
  skipCommands?: boolean;
}

const SECRET_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "fellow/cowork/den PAT", regex: /(?:fellow|cowork|den)_pat_[A-Za-z0-9_-]{4,}/ },
  { label: "GitHub PAT (ghp_)", regex: /ghp_[A-Za-z0-9]{4,}/ },
  { label: "API secret key (sk-)", regex: /sk-[A-Za-z0-9]{20,}/ },
  { label: "AWS access key (AKIA)", regex: /AKIA[0-9A-Z]{16}/ },
  { label: "Private key block", regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
];

const MAX_SCAN_BYTES = 2 * 1024 * 1024;

function tailText(text: string, maxLines = 5, maxChars = 400): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  const lines = trimmed.split(/\r?\n/).slice(-maxLines).join("\n");
  return lines.length > maxChars ? `...${lines.slice(-maxChars)}` : lines;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isNonEmptyEvidence(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
}

function makeResult(
  guard: GuardDef,
  fallbackId: string,
  passed: boolean,
  message: string,
): GuardResult {
  const result: GuardResult = {
    id: guard.id ?? fallbackId,
    type: guard.type,
    passed,
    message,
  };
  if (guard.guideOnFail) {
    result.guideOnFail = guard.guideOnFail;
  }
  return result;
}

function evaluateSingleGuard(
  repoRoot: string,
  guard: GuardDef,
  index: number,
  ctx: GuardContext,
  changedFiles: string[],
): GuardResult {
  const fallbackId = `${guard.type}-${index + 1}`;

  switch (guard.type) {
    case "adrImmutable": {
      const dir = normalizePosixPath(guard.dir ?? "docs/adr").replace(/\/+$/, "");
      const modifiedCommitted = getModifiedCommittedFiles(repoRoot);
      const adrRegex =
        dir === "docs/adr"
          ? /^docs\/adr\/\d{4}-.*\.md$/
          : new RegExp(`^${escapeRegex(dir)}/.*$`);
      const violations = modifiedCommitted.filter((f) => adrRegex.test(f));

      if (violations.length > 0) {
        return makeResult(
          guard,
          fallbackId,
          false,
          `이미 커밋된 ADR 파일 수정/삭제가 감지되었습니다: ${violations.join(", ")} (새 ADR 파일을 추가하세요)`,
        );
      }
      return makeResult(
        guard,
        fallbackId,
        true,
        `커밋된 ADR 불변 검증 통과 (${dir})`,
      );
    }

    case "specUpdated": {
      const dir = normalizePosixPath(guard.dir ?? "docs/specs").replace(/\/+$/, "");
      const matched = changedFiles.filter(
        (f) => f === dir || f.startsWith(`${dir}/`),
      );
      if (matched.length === 0) {
        return makeResult(
          guard,
          fallbackId,
          false,
          `${dir}/ 하위에 변경된 명세 파일이 없습니다.`,
        );
      }
      return makeResult(
        guard,
        fallbackId,
        true,
        `명세 변경 확인: ${matched.slice(0, 5).join(", ")}`,
      );
    }

    case "fileExists": {
      const targets = [
        ...(guard.path ? [guard.path] : []),
        ...(guard.paths ?? []),
      ];
      if (targets.length === 0) {
        return makeResult(
          guard,
          fallbackId,
          false,
          "fileExists 가드에 확인할 path/paths가 지정되지 않았습니다.",
        );
      }
      const missing = targets.filter(
        (relPath) => !fs.existsSync(path.resolve(repoRoot, relPath)),
      );
      if (missing.length > 0) {
        return makeResult(
          guard,
          fallbackId,
          false,
          `필수 파일이 없습니다: ${missing.join(", ")}`,
        );
      }
      return makeResult(
        guard,
        fallbackId,
        true,
        `필수 파일 존재 확인 (${targets.length}개)`,
      );
    }

    case "command": {
      if (ctx.skipCommands) {
        return makeResult(
          guard,
          fallbackId,
          true,
          `명령 가드 건너뜀 (--skip-commands): ${guard.cmd}`,
        );
      }
      const res = spawnSync(guard.cmd, {
        cwd: repoRoot,
        shell: true,
        encoding: "utf8",
        windowsHide: true,
        timeout: 120_000,
        maxBuffer: 10 * 1024 * 1024,
      });
      if (res.status === 0) {
        return makeResult(guard, fallbackId, true, `명령 통과: ${guard.cmd}`);
      }
      const errTail = tailText(res.stderr || res.stdout || res.error?.message || "");
      return makeResult(
        guard,
        fallbackId,
        false,
        `명령 실패 (exit ${res.status ?? 1}): ${guard.cmd}${errTail ? `\n${errTail}` : ""}`,
      );
    }

    case "noSecretMatch": {
      const findings: string[] = [];
      for (const relFile of changedFiles) {
        const absFile = path.resolve(repoRoot, relFile);
        if (!fs.existsSync(absFile)) continue;
        let stat: fs.Stats;
        try {
          stat = fs.statSync(absFile);
        } catch {
          continue;
        }
        if (!stat.isFile() || stat.size > MAX_SCAN_BYTES) continue;

        let buf: Buffer;
        try {
          buf = fs.readFileSync(absFile);
        } catch {
          continue;
        }
        // 바이너리 파일은 건너뛴다.
        if (buf.includes(0)) continue;

        const text = buf.toString("utf8");
        const lines = text.split(/\r?\n/);
        for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
          const line = lines[lineIdx] ?? "";
          for (const pattern of SECRET_PATTERNS) {
            if (pattern.regex.test(line)) {
              findings.push(`${relFile}:${lineIdx + 1} (${pattern.label})`);
              break;
            }
          }
        }
      }

      if (findings.length > 0) {
        return makeResult(
          guard,
          fallbackId,
          false,
          `비밀값 패턴이 감지되었습니다 (원문 생략): ${findings.slice(0, 10).join(", ")}`,
        );
      }
      return makeResult(
        guard,
        fallbackId,
        true,
        `변경 파일 비밀값 스캔 통과 (${changedFiles.length}개 파일)`,
      );
    }

    case "evidenceRequired": {
      const value = ctx.evidence?.[guard.key];
      if (!isNonEmptyEvidence(value)) {
        return makeResult(
          guard,
          fallbackId,
          false,
          `필수 증적 '${guard.key}'가 비어 있습니다. --evidence '{"${guard.key}":"..."}'로 전달하세요.`,
        );
      }
      return makeResult(
        guard,
        fallbackId,
        true,
        `증적 확인됨: ${guard.key}`,
      );
    }
  }
}

/**
 * 주어진 가드 목록을 현재 저장소 상태에서 평가해 결과 배열을 반환한다.
 */
export function evaluateGuards(
  repoRoot: string,
  guards: GuardDef[],
  ctx: GuardContext = {},
): GuardResult[] {
  if (guards.length === 0) return [];
  const changedFiles = ctx.changedFiles ?? getChangedFiles(repoRoot);
  return guards.map((guard, index) =>
    evaluateSingleGuard(repoRoot, guard, index, ctx, changedFiles),
  );
}
