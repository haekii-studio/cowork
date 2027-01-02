#!/usr/bin/env node
import { Command } from "commander";
import pc from "picocolors";
import {
  runLoginCommand,
  runLogoutCommand,
  runProfileListCommand,
  runProfileUseCommand,
  runWhoamiCommand,
} from "../commands/auth.js";
import { runPreCommitHookCommand } from "../commands/hook.js";
import { runInitCommand } from "../commands/init.js";
import {
  runKbGetCommand,
  runKbPinnedCommand,
  runKbProposeCommand,
  runKbSearchCommand,
} from "../commands/kb.js";
import {
  runNextCommand,
  runStartCommand,
  runStatusCommand,
  runVerifyCommand,
} from "../commands/workflow.js";

const program = new Command();

program
  .name("fellow")
  .description("Fellow CLI — XState v5 워크플로우 하네스 및 지식베이스 클라이언트")
  .version("0.1.0");

program
  .command("init")
  .description("저장소에 AGENTS.md 진입 블록, .fellow/config.yml, Git 훅을 초기화합니다.")
  .option("--hooks <mode>", "Git 훅 설치 방식 (lefthook | githooks)")
  .option("--pack <ref>", "기본 워크플로우 팩 참조 (예: builtin:spec-and-decision)")
  .option("--server-url <url>", "기본 Fellow 서버 URL")
  .option("--profile <name>", "기본 프로필 이름")
  .action((opts: { hooks?: string; pack?: string; serverUrl?: string; profile?: string }) => {
    runInitCommand(opts);
  });

program
  .command("start <pack>")
  .description("지정한 팩으로 XState 워크플로우를 시작합니다.")
  .option("--quick", "사소한 수정을 위한 quick 모드로 시작 (pre-commit 우회)")
  .action((pack: string, opts: { quick?: boolean }) => {
    runStartCommand(pack, opts);
  });

program
  .command("next [event]")
  .description("현재 상태에서 다음 이벤트로 전이합니다.")
  .option("--scope <scope>", "전이 범위 메모")
  .option("--evidence <json>", "가드 평가용 JSON 객체 증빙")
  .option("--skip-commands", "명령 실행 가드 건너뛰기")
  .action(
    (
      event: string | undefined,
      opts: { scope?: string; evidence?: string; skipCommands?: boolean },
    ) => {
      runNextCommand(event, opts);
    },
  );

program
  .command("verify")
  .description("현재 상태/전이 가드를 검증하고 통과 시 완료 상태로 전이합니다.")
  .option("--skip-commands", "명령 실행 가드 건너뛰기")
  .action((opts: { skipCommands?: boolean }) => {
    runVerifyCommand(opts);
  });

program
  .command("status")
  .description("현재 워크플로우 실행 상태를 표시합니다.")
  .option("--json", "JSON 형식으로 출력")
  .action((opts: { json?: boolean }) => {
    runStatusCommand(opts);
  });

const hookCmd = program.command("hook").description("Git 훅 연동 명령");
hookCmd
  .command("pre-commit")
  .description("워크플로우 완료 여부를 검증하는 pre-commit 게이트")
  .action(() => {
    runPreCommitHookCommand();
  });

program
  .command("login")
  .description("Fellow 서버에 OAuth 2.1 PKCE 또는 PAT로 로그인합니다.")
  .option("--url <url>", "Fellow 서버 URL")
  .option("--profile <name>", "저장할 프로필 이름 (기본: default)")
  .option("--token <pat>", "비대화형 PAT 토큰 로그인")
  .option("--no-open-browser", "브라우저 자동 열기 비활성화")
  .action(
    async (opts: { url?: string; profile?: string; token?: string; openBrowser?: boolean }) => {
      await runLoginCommand(opts);
    },
  );

program
  .command("logout")
  .description("저장된 인증 토큰을 폐기하고 키체인에서 삭제합니다.")
  .option("--profile <name>", "대상 프로필 이름")
  .action(async (opts: { profile?: string }) => {
    await runLogoutCommand(opts);
  });

program
  .command("whoami")
  .description("현재 인증된 계정과 프로필 정보를 조회합니다.")
  .option("--profile <name>", "대상 프로필 이름")
  .option("--json", "JSON 형식으로 출력")
  .action(async (opts: { profile?: string; json?: boolean }) => {
    await runWhoamiCommand(opts);
  });

const profileCmd = program.command("profile").description("멀티 워크스페이스 프로필 관리");
profileCmd
  .command("list")
  .description("등록된 프로필 목록을 출력합니다.")
  .action(() => {
    runProfileListCommand();
  });
profileCmd
  .command("use <name>")
  .description("기본 프로필을 변경합니다.")
  .action((name: string) => {
    runProfileUseCommand(name);
  });

const kbCmd = program.command("kb").description("Fellow 지식베이스 조회 및 변경 제안");
kbCmd
  .command("pinned")
  .description("상시 주입용 핵심(pinned) 지식 요약을 조회합니다.")
  .option("--profile <name>", "대상 프로필 이름")
  .option("--json", "JSON 형식으로 출력")
  .action(async (opts: { profile?: string; json?: boolean }) => {
    await runKbPinnedCommand(opts);
  });
kbCmd
  .command("search [q]")
  .description("지식베이스 항목을 검색합니다.")
  .option("--namespace <ns>", "네임스페이스 필터")
  .option("--profile <name>", "대상 프로필 이름")
  .option("--json", "JSON 형식으로 출력")
  .action(async (q: string | undefined, opts: { namespace?: string; profile?: string; json?: boolean }) => {
    await runKbSearchCommand(q, opts);
  });
kbCmd
  .command("get <entityKey>")
  .description("지식베이스 항목 상세 및 관계를 조회합니다.")
  .option("--impact", "영향도 분석 결과 함께 조회")
  .option("--profile <name>", "대상 프로필 이름")
  .option("--json", "JSON 형식으로 출력")
  .action(async (entityKey: string, opts: { impact?: boolean; profile?: string; json?: boolean }) => {
    await runKbGetCommand(entityKey, opts);
  });
kbCmd
  .command("propose <entityKey>")
  .description("원본 비파괴 지식 변경 제안을 승인 큐에 등록합니다.")
  .requiredOption("--domain <group>", "도메인 그룹 (예: services, policies, hosts)")
  .option("--kind <kind>", "제안 유형 (create | update | supersede)", "update")
  .requiredOption("--patch <json>", "변경할 JSON 패치 객체")
  .requiredOption("--reason <text>", "변경 사유")
  .option("--profile <name>", "대상 프로필 이름")
  .option("--json", "JSON 형식으로 출력")
  .action(
    async (
      entityKey: string,
      opts: {
        domain: string;
        kind?: "create" | "update" | "supersede";
        patch: string;
        reason: string;
        profile?: string;
        json?: boolean;
      },
    ) => {
      await runKbProposeCommand(entityKey, opts);
    },
  );

program.parseAsync(process.argv).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(pc.red(`오류: ${message}`));
  process.exitCode = 1;
});
