import pc from "picocolors";
import { getWorkflowStatus } from "../core/machine-runner.js";
import { findRepoRoot } from "../infra/git.js";

/**
 * Git pre-commit 훅 게이트.
 * 워크플로우가 완료(`isFinal`)되었거나 `--quick` 모드일 때만 커밋을 허용합니다.
 */
export function runPreCommitHookCommand(): void {
  if (process.env.FELLOW_SKIP_HOOK === "1") {
    console.log(pc.yellow("안내: FELLOW_SKIP_HOOK=1 설정으로 pre-commit 게이트를 건너뜁니다."));
    return;
  }

  const repoRoot = findRepoRoot();
  const status = getWorkflowStatus(repoRoot);

  if (status?.quickMode === true) {
    console.log(pc.yellow(`안내: quick 모드(${status.packRef}) 실행 중이므로 커밋을 허용합니다.`));
    return;
  }

  if (status?.isFinal === true) {
    return;
  }

  console.error(pc.red("✗ Fellow pre-commit 게이트 차단: 완료된 워크플로우 상태가 아닙니다."));
  if (!status) {
    console.error("  현재 실행 중인 워크플로우(.fellow/state.json)가 없습니다.");
    console.error("  복구 방법:");
    console.error("    1) fellow start builtin:spec-and-decision");
    console.error("    2) 작업 후 fellow next / fellow verify 로 완료 상태 도달");
  } else {
    console.error(`  현재 상태: ${status.currentState} (${status.packRef})`);
    console.error("  복구 방법:");
    console.error("    1) fellow status   — 현재 상태 및 최근 가드 확인");
    console.error("    2) fellow verify   — 가드 검증 및 완료 전이");
  }
  console.error("  긴급 우회: FELLOW_SKIP_HOOK=1 git commit ...");
  process.exitCode = 1;
}
