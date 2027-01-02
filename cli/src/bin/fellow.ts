#!/usr/bin/env node
import { Command } from "commander";
import {
  runLoginCommand,
  runLogoutCommand,
  runProfileListCommand,
  runProfileUseCommand,
  runWhoamiCommand,
} from "../commands/auth.js";
import {
  runDriftCommand,
  runInstallCommand,
  runProposeCommand,
  runPublishCommand,
  runPullCommand,
} from "../commands/catalog.js";
import { runInitCommand } from "../commands/init.js";
import {
  runKbGetCommand,
  runKbPinnedCommand,
  runKbProposeCommand,
  runKbSearchCommand,
} from "../commands/kb.js";
import { mapUnknownErrorToCliError } from "../core/errors.js";
import { printCliError, resolveOutputFormat, type OutputOptionInput } from "../core/output.js";

const program = new Command();

function withGlobalOutput<T extends OutputOptionInput>(opts: T): T {
  const globalOpts = program.opts<{ output?: string }>();
  return {
    ...opts,
    output: opts.output ?? globalOpts.output,
  };
}

function withOutputFlags(cmd: Command): Command {
  return cmd
    .option("-o, --output <format>", "출력 형식 (text | json)")
    .option("--json", "JSON 형식으로 출력");
}

program
  .name("fellow")
  .description("Fellow CLI — 표준 Skill·Rule·MCP 배포 및 지식베이스 클라이언트")
  .version("0.2.0")
  .enablePositionalOptions()
  .option("-o, --output <format>", "출력 형식 (text | json)");

withOutputFlags(
  program
    .command("init")
    .description("저장소에 .fellow/lock.json 메타데이터를 초기화합니다.")
    .option("--project <slug>", "Fellow 프로젝트 슬러그")
    .option("--url <url>", "Fellow 서버 URL")
    .option("--no-server-url", ".fellow/lock.json에 serverUrl을 기록하지 않음 (공개 저장소용)")
    .option("--targets <list>", "배치 어댑터 목록 (antigravity,claude,cursor,codex,mcp)")
    .option("--profile <name>", "기본 서버 URL을 가져올 프로필 이름")
    .option("--register", "서버에 프로젝트가 없으면 자동 등록")
    .option("--name <name>", "--register 시 프로젝트 표시 이름")
    .option("--visibility <vis>", "--register 시 공개 범위 (public | private | internal)"),
).action(
  async (opts: {
    project?: string;
    url?: string;
    serverUrl?: boolean;
    targets?: string;
    profile?: string;
    register?: boolean;
    name?: string;
    visibility?: "public" | "private" | "internal";
    output?: string;
    json?: boolean;
  }) => {
    await runInitCommand(withGlobalOutput(opts));
  },
);

withOutputFlags(
  program
    .command("install <keys...>")
    .description("표준 Skill·Rule·MCP 자산을 캐시에 받아 도구별 네이티브 경로에 자동 배치합니다.")
    .option("--project <slug>", "Fellow 프로젝트 슬러그")
    .option("--targets <list>", "배치 어댑터 목록 (antigravity,claude,cursor,codex,mcp)")
    .option("--profile <name>", "대상 프로필 이름"),
).action(
  async (
    keys: string[],
    opts: { project?: string; targets?: string; profile?: string; output?: string; json?: boolean },
  ) => {
    await runInstallCommand(keys, withGlobalOutput(opts));
  },
);

withOutputFlags(
  program
    .command("pull")
    .description(".fellow/lock.json 기준으로 표준 자산을 동기화하거나 --frozen으로 드리프트를 차단합니다.")
    .option("--frozen", "파일 수정 없이 로컬 해시 드리프트만 검증 (CI용)")
    .option("--remote", "--frozen 시 서버 최신 버전과도 함께 비교")
    .option("--project <slug>", "Fellow 프로젝트 슬러그")
    .option("--targets <list>", "배치 어댑터 목록 (antigravity,claude,cursor,codex,mcp)")
    .option("--profile <name>", "대상 프로필 이름"),
).action(
  async (opts: {
    frozen?: boolean;
    remote?: boolean;
    project?: string;
    targets?: string;
    profile?: string;
    output?: string;
    json?: boolean;
  }) => {
    await runPullCommand(withGlobalOutput(opts));
  },
);

withOutputFlags(
  program
    .command("drift")
    .description("로컬 배치 파일 해시와 서버 최신 버전을 대조해 드리프트를 점검합니다.")
    .option("--project <slug>", "Fellow 프로젝트 슬러그")
    .option("--profile <name>", "대상 프로필 이름"),
).action(
  async (opts: { project?: string; profile?: string; output?: string; json?: boolean }) => {
    await runDriftCommand(withGlobalOutput(opts));
  },
);

withOutputFlags(
  program
    .command("publish <path>")
    .description("로컬 SKILL.md 디렉터리 또는 .md 규칙 파일을 Fellow 서버에 직접 발행합니다.")
    .option("--type <type>", "자산 유형 (skill | rule | guide | mcp)")
    .option("--slug <slug>", "자산 슬러그 재정의")
    .option("--title <title>", "표시 제목 재정의")
    .option("--description <text>", "설명 재정의")
    .option("--version <semver>", "발행 버전 재정의")
    .option("--changelog <text>", "변경 요약")
    .option("--visibility <vis>", "공개 범위 (public | org_private)")
    .option("--audience <aud>", "대상 역할 (dev | ops | docs | all)")
    .option("--runtime <rt>", "실행 환경 (workspace | assistant | universal)")
    .option("--tags <list>", "쉼표 구분 태그 목록")
    .option("--status <status>", "검증 상태 (verified | inferred | needs-review)")
    .option("--profile <name>", "대상 프로필 이름"),
).action(
  async (
    targetPath: string,
    opts: {
      type?: string;
      slug?: string;
      title?: string;
      description?: string;
      version?: string;
      changelog?: string;
      visibility?: "public" | "org_private";
      audience?: "dev" | "ops" | "docs" | "all";
      runtime?: "workspace" | "assistant" | "universal";
      tags?: string;
      status?: "verified" | "inferred" | "needs-review";
      profile?: string;
      output?: string;
      json?: boolean;
    },
  ) => {
    await runPublishCommand(targetPath, withGlobalOutput(opts));
  },
);

withOutputFlags(
  program
    .command("propose <path>")
    .description("로컬 수정본을 Fellow 카탈로그 승인 큐에 역기여 제안으로 제출합니다.")
    .requiredOption("--summary <text>", "개선 사유 요약 (3자 이상)")
    .option("--key <canonicalKey>", "대상 카탈로그 키 재정의")
    .option("--base-version <semver>", "기준 버전 재정의")
    .option("--type <type>", "자산 유형 (skill | rule | guide | mcp)")
    .option("--slug <slug>", "자산 슬러그 재정의")
    .option("--profile <name>", "대상 프로필 이름"),
).action(
  async (
    targetPath: string,
    opts: {
      summary: string;
      key?: string;
      baseVersion?: string;
      type?: string;
      slug?: string;
      profile?: string;
      output?: string;
      json?: boolean;
    },
  ) => {
    await runProposeCommand(targetPath, withGlobalOutput(opts));
  },
);

withOutputFlags(
  program
    .command("login")
    .description("Fellow 서버에 OAuth 2.1 PKCE 또는 PAT로 로그인합니다. (.fellow/lock.json 자동 감지 지원)")
    .option("--url <url>", "Fellow 서버 URL")
    .option("--profile <name>", "저장할 프로필 이름 (기본: default)")
    .option("--token <pat>", "비대화형 PAT 토큰 로그인")
    .option("--no-open-browser", "브라우저 자동 열기 비활성화"),
).action(
  async (opts: {
    url?: string;
    profile?: string;
    token?: string;
    openBrowser?: boolean;
    output?: string;
    json?: boolean;
  }) => {
    await runLoginCommand(withGlobalOutput(opts));
  },
);

withOutputFlags(
  program
    .command("logout")
    .description("저장된 인증 토큰을 폐기하고 키체인에서 삭제합니다.")
    .option("--profile <name>", "대상 프로필 이름"),
).action(async (opts: { profile?: string; output?: string; json?: boolean }) => {
  await runLogoutCommand(withGlobalOutput(opts));
});

withOutputFlags(
  program
    .command("whoami")
    .description("현재 인증된 계정과 프로필 정보를 조회합니다.")
    .option("--profile <name>", "대상 프로필 이름"),
).action(async (opts: { profile?: string; output?: string; json?: boolean }) => {
  await runWhoamiCommand(withGlobalOutput(opts));
});

const profileCmd = program.command("profile").description("멀티 워크스페이스 프로필 관리");
withOutputFlags(
  profileCmd.command("list").description("등록된 프로필 목록을 출력합니다."),
).action((opts: { output?: string; json?: boolean }) => {
  runProfileListCommand(withGlobalOutput(opts));
});
withOutputFlags(
  profileCmd.command("use <name>").description("기본 프로필을 변경합니다."),
).action((name: string, opts: { output?: string; json?: boolean }) => {
  runProfileUseCommand(name, withGlobalOutput(opts));
});

const kbCmd = program.command("kb").description("Fellow 지식베이스 조회 및 변경 제안");
withOutputFlags(
  kbCmd
    .command("pinned")
    .description("상시 주입용 핵심(pinned) 지식 요약을 조회합니다.")
    .option("--profile <name>", "대상 프로필 이름"),
).action(async (opts: { profile?: string; output?: string; json?: boolean }) => {
  await runKbPinnedCommand(withGlobalOutput(opts));
});
withOutputFlags(
  kbCmd
    .command("search [q]")
    .description("지식베이스 항목을 검색합니다.")
    .option("--namespace <ns>", "네임스페이스 필터")
    .option("--profile <name>", "대상 프로필 이름"),
).action(
  async (
    q: string | undefined,
    opts: { namespace?: string; profile?: string; output?: string; json?: boolean },
  ) => {
    await runKbSearchCommand(q, withGlobalOutput(opts));
  },
);
withOutputFlags(
  kbCmd
    .command("get <entityKey>")
    .description("지식베이스 항목 상세 및 관계를 조회합니다.")
    .option("--impact", "영향도 분석 결과 함께 조회")
    .option("--profile <name>", "대상 프로필 이름"),
).action(
  async (
    entityKey: string,
    opts: { impact?: boolean; profile?: string; output?: string; json?: boolean },
  ) => {
    await runKbGetCommand(entityKey, withGlobalOutput(opts));
  },
);
withOutputFlags(
  kbCmd
    .command("propose <entityKey>")
    .description("원본 비파괴 지식 변경 제안을 승인 큐에 등록합니다.")
    .requiredOption("--domain <group>", "도메인 그룹 (예: services, policies, hosts)")
    .option("--kind <kind>", "제안 유형 (create | update | supersede)", "update")
    .requiredOption("--patch <json>", "변경할 JSON 패치 객체")
    .requiredOption("--reason <text>", "변경 사유")
    .option("--profile <name>", "대상 프로필 이름"),
).action(
  async (
    entityKey: string,
    opts: {
      domain: string;
      kind?: "create" | "update" | "supersede";
      patch: string;
      reason: string;
      profile?: string;
      output?: string;
      json?: boolean;
    },
  ) => {
    await runKbProposeCommand(entityKey, withGlobalOutput(opts));
  },
);

program.parseAsync(process.argv).catch((error: unknown) => {
  const cliError = mapUnknownErrorToCliError(error);
  let format: "text" | "json" = "text";
  try {
    format = resolveOutputFormat(undefined, process.argv);
  } catch {
    format = "text";
  }
  printCliError(cliError, format);
  process.exitCode = cliError.exitCode;
});
