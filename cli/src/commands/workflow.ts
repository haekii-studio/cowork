import pc from "picocolors";
import {
  advanceWorkflow,
  getWorkflowStatus,
  startWorkflow,
  verifyWorkflow,
  type StepOutput,
} from "../core/machine-runner.js";
import { findRepoRoot } from "../infra/git.js";

export interface StartCommandOptions {
  quick?: boolean;
}

export interface NextCommandOptions {
  scope?: string;
  evidence?: string;
  skipCommands?: boolean;
}

export interface VerifyCommandOptions {
  skipCommands?: boolean;
}

export interface StatusCommandOptions {
  json?: boolean;
}

function printStepOutput(output: StepOutput): void {
  const { state } = output;
  const headerColor = output.blocked ? pc.red : state.isFinal ? pc.green : pc.cyan;
  const statusTag = state.isFinal ? "완료" : output.blocked ? "차단됨" : "진행중";
  const quickTag = state.quickMode ? pc.yellow(" [quick]") : "";

  console.log(
    `${headerColor(`[${state.currentState}]`)} ${pc.bold(state.packName)} (${statusTag})${quickTag}`,
  );
  if (output.description) {
    console.log(`  ${output.description}`);
  }
  if (output.message) {
    console.log(`  ${output.blocked ? pc.red("!") : pc.green("i")} ${output.message}`);
  }

  if (output.copiedTemplates.length > 0) {
    console.log(pc.bold("\n복사된 템플릿:"));
    for (const tpl of output.copiedTemplates) {
      console.log(`  + ${tpl}`);
    }
  }

  if (output.guards.length > 0) {
    console.log(pc.bold("\n가드 결과:"));
    for (const guard of output.guards) {
      const icon = guard.passed ? pc.green("✓") : pc.red("✗");
      console.log(`  ${icon} ${pc.bold(guard.id)} ${pc.dim(`(${guard.type})`)}: ${guard.message}`);
      if (!guard.passed && guard.guideOnFail) {
        console.log(`    ${pc.yellow("복구 안내:")} ${guard.guideOnFail}`);
      }
    }
  }

  if (output.guides.length > 0) {
    console.log(pc.bold("\n주입된 가이드:"));
    for (const guide of output.guides) {
      const overrideLabel = guide.isOverride ? pc.magenta(" [override]") : "";
      console.log(
        `  - ${pc.cyan(guide.file)} ${pc.dim(`(${guide.source})`)}${overrideLabel} — ${guide.reason}`,
      );
      if (guide.content.trim()) {
        const preview = guide.content.trim();
        console.log(preview);
        console.log("");
      }
    }
  }

  if (output.availableEvents.length > 0) {
    console.log(
      `${pc.bold("다음 이벤트:")} ${output.availableEvents.map((ev) => pc.cyan(ev)).join(", ")}`,
    );
  }
}

export function runStartCommand(packRef: string, options: StartCommandOptions): void {
  const repoRoot = findRepoRoot();
  const output = startWorkflow(repoRoot, packRef, { quick: Boolean(options.quick) });
  printStepOutput(output);
  if (output.blocked) {
    process.exitCode = 1;
  }
}

export function runNextCommand(event: string | undefined, options: NextCommandOptions): void {
  let evidence: Record<string, unknown> | undefined;
  if (options.evidence !== undefined) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(options.evidence);
    } catch {
      throw new Error("--evidence 는 유효한 JSON 객체 문자열이어야 합니다.");
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("--evidence 는 JSON 객체({ ... })여야 합니다.");
    }
    evidence = parsed as Record<string, unknown>;
  }

  const repoRoot = findRepoRoot();
  const output = advanceWorkflow(repoRoot, event, evidence, {
    scope: options.scope,
    skipCommands: options.skipCommands,
  });
  printStepOutput(output);
  if (output.blocked) {
    process.exitCode = 1;
  }
}

export function runVerifyCommand(options: VerifyCommandOptions): void {
  const repoRoot = findRepoRoot();
  const output = verifyWorkflow(repoRoot, { skipCommands: options.skipCommands });
  printStepOutput(output);
  if (output.blocked) {
    process.exitCode = 1;
  }
}

export function runStatusCommand(options: StatusCommandOptions): void {
  const repoRoot = findRepoRoot();
  const status = getWorkflowStatus(repoRoot);

  if (options.json) {
    console.log(JSON.stringify(status, null, 2));
    return;
  }

  if (!status) {
    console.log(
      pc.dim("실행 중인 워크플로우가 없습니다. 'fellow start builtin:spec-and-decision' 으로 시작하세요."),
    );
    return;
  }

  const stateLabel = status.isFinal ? pc.green("완료") : pc.yellow("진행중");
  const quickLabel = status.quickMode ? pc.yellow(" [quick]") : "";
  console.log(`${pc.bold("워크플로우:")} ${status.packName} (${status.packRef})`);
  console.log(`${pc.bold("현재 상태:")}  ${pc.cyan(status.currentState)} — ${stateLabel}${quickLabel}`);
  console.log(`${pc.bold("실행 ID:")}    ${status.runId}`);
  if (status.scope) {
    console.log(`${pc.bold("범위:")}       ${status.scope}`);
  }
  console.log(`${pc.bold("업데이트:")}   ${status.updatedAt}`);

  if (status.copiedTemplates.length > 0) {
    console.log(`${pc.bold("템플릿:")}     ${status.copiedTemplates.join(", ")}`);
  }

  if (status.lastGuards.length > 0) {
    console.log(pc.bold("최근 가드:"));
    for (const guard of status.lastGuards) {
      const icon = guard.passed ? pc.green("✓") : pc.red("✗");
      console.log(`  ${icon} ${guard.id}: ${guard.message}`);
    }
  }

  if (status.history.length > 0) {
    console.log(pc.bold("전이 이력:"));
    for (const entry of status.history) {
      const arrow = entry.from ? `${entry.from} -> ${entry.to}` : entry.to;
      console.log(`  ${pc.dim(entry.at)} [${entry.event}] ${arrow}`);
    }
  }
}
