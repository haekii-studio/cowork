import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import pc from "picocolors";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { writeDefaultFellowConfig } from "../core/config.js";
import { findRepoRoot, runGit } from "../infra/git.js";

export type HooksMode = "lefthook" | "githooks";

export interface InitCommandOptions {
  hooks?: string;
  pack?: string;
  serverUrl?: string;
  profile?: string;
}

const MARKER_START = "<!-- fellow:start -->";
const MARKER_END = "<!-- fellow:end -->";

function buildManagedAgentsBlock(packRef?: string): string {
  const defaultPack = packRef?.trim() || "builtin:spec-and-decision";
  return [
    MARKER_START,
    "## Fellow Workflow Harness",
    `1. 작업 시작 전 \`fellow start ${defaultPack}\` 를 실행해 현재 단계와 가이드를 주입받으세요.`,
    "2. 단계 전환은 `fellow next [event]`, 커밋 전 검증은 `fellow verify` 로 수행하세요.",
    "3. 주입된 가이드와 `localOverrides` 규칙을 따르며, 커밋된 ADR(`docs/adr/`)은 직접 수정하지 마세요.",
    "4. 지식베이스 조회·제안은 `fellow kb pinned`, `fellow kb search`, `fellow kb propose` 를 사용하세요.",
    "5. 긴급 수동 수정 시에만 `fellow start <pack> --quick` 또는 `FELLOW_SKIP_HOOK=1` 을 사용하세요.",
    MARKER_END,
  ].join("\n");
}

function upsertAgentsMd(repoRoot: string, packRef?: string): "created" | "updated" | "unchanged" {
  const agentsPath = path.join(repoRoot, "AGENTS.md");
  const block = buildManagedAgentsBlock(packRef);

  if (!existsSync(agentsPath)) {
    writeFileSync(agentsPath, `${block}\n`, "utf8");
    return "created";
  }

  const existing = readFileSync(agentsPath, "utf8");
  const startIdx = existing.indexOf(MARKER_START);
  const endIdx = existing.indexOf(MARKER_END);

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = existing.slice(0, startIdx);
    const after = existing.slice(endIdx + MARKER_END.length);
    const next = `${before}${block}${after}`;
    if (next === existing) {
      return "unchanged";
    }
    writeFileSync(agentsPath, next, "utf8");
    return "updated";
  }

  const separator = existing.endsWith("\n\n") ? "" : existing.endsWith("\n") ? "\n" : "\n\n";
  writeFileSync(agentsPath, `${existing}${separator}${block}\n`, "utf8");
  return "updated";
}

function installGitHooks(repoRoot: string): string {
  const hooksDir = path.join(repoRoot, ".githooks");
  const preCommitPath = path.join(hooksDir, "pre-commit");
  mkdirSync(hooksDir, { recursive: true });

  const script = ["#!/usr/bin/env sh", "set -e", "fellow hook pre-commit", ""].join("\n");
  writeFileSync(preCommitPath, script, { encoding: "utf8", mode: 0o755 });
  try {
    chmodSync(preCommitPath, 0o755);
  } catch {
    // Windows 파일시스템에서는 POSIX 실행 비트 변경이 무시될 수 있습니다.
  }

  const gitRes = runGit(["config", "core.hooksPath", ".githooks"], repoRoot);
  if (gitRes.status !== 0) {
    throw new Error(`git config core.hooksPath 설정 실패: ${gitRes.stderr.trim()}`);
  }
  return preCommitPath;
}

function installLefthook(repoRoot: string): "created" | "updated" | "unchanged" {
  const lefthookPath = path.join(repoRoot, "lefthook.yml");
  const gateCommand = { run: "fellow hook pre-commit" };

  if (!existsSync(lefthookPath)) {
    const doc = {
      "pre-commit": {
        commands: {
          "workflow-gate": gateCommand,
        },
      },
    };
    writeFileSync(lefthookPath, stringifyYaml(doc), "utf8");
    return "created";
  }

  const raw = readFileSync(lefthookPath, "utf8");
  if (/^\s*workflow-gate\s*:/m.test(raw)) {
    return "unchanged";
  }

  const parsed: unknown = parseYaml(raw);
  const root =
    typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  const preCommit =
    typeof root["pre-commit"] === "object" &&
    root["pre-commit"] !== null &&
    !Array.isArray(root["pre-commit"])
      ? (root["pre-commit"] as Record<string, unknown>)
      : {};
  const commands =
    typeof preCommit.commands === "object" &&
    preCommit.commands !== null &&
    !Array.isArray(preCommit.commands)
      ? (preCommit.commands as Record<string, unknown>)
      : {};

  commands["workflow-gate"] = gateCommand;
  preCommit.commands = commands;
  root["pre-commit"] = preCommit;

  writeFileSync(lefthookPath, stringifyYaml(root), "utf8");
  return "updated";
}

function resolveHooksMode(repoRoot: string, requested?: string): HooksMode {
  if (requested) {
    const normalized = requested.trim().toLowerCase();
    if (normalized === "lefthook" || normalized === "githooks") {
      return normalized;
    }
    throw new Error("--hooks 옵션은 lefthook 또는 githooks 여야 합니다.");
  }
  return existsSync(path.join(repoRoot, "lefthook.yml")) ? "lefthook" : "githooks";
}

export function runInitCommand(options: InitCommandOptions): void {
  const repoRoot = findRepoRoot();
  const hooksMode = resolveHooksMode(repoRoot, options.hooks);

  const agentsResult = upsertAgentsMd(repoRoot, options.pack);
  const configResult = writeDefaultFellowConfig(repoRoot, {
    pack: options.pack,
    serverUrl: options.serverUrl,
    profile: options.profile,
    hooksMode,
  });

  console.log(pc.green("✓ Fellow CLI 초기화 완료"));
  console.log(`  저장소:         ${repoRoot}`);
  console.log(`  AGENTS.md:      ${agentsResult}`);
  console.log(
    `  .fellow/config: ${configResult.created ? "created" : "unchanged"} (${path.relative(repoRoot, configResult.path)})`,
  );

  if (hooksMode === "githooks") {
    const hookPath = installGitHooks(repoRoot);
    console.log(
      `  Git hooks:      githooks (${path.relative(repoRoot, hookPath)}, core.hooksPath=.githooks)`,
    );
  } else {
    const lhResult = installLefthook(repoRoot);
    console.log(`  Git hooks:      lefthook (lefthook.yml ${lhResult}, workflow-gate)`);
  }
}
