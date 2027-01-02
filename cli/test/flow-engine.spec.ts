import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { stringify as stringifyYaml } from "yaml";
import { writeDefaultFellowConfig } from "../src/core/config.js";
import { loadFlowDefinition } from "../src/core/flow-schema.js";
import { evaluateGuards } from "../src/core/guards.js";
import { collectGuidesForState } from "../src/core/guide-injector.js";
import {
  advanceWorkflow,
  getWorkflowStatus,
  startWorkflow,
  verifyWorkflow,
} from "../src/core/machine-runner.js";
import { resolveSinglePack } from "../src/core/source-resolver.js";
import { runGit } from "../src/infra/git.js";

const tempDirs: string[] = [];

function createTempRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fellow-cli-core-"));
  tempDirs.push(dir);
  runGit(["init"], dir);
  runGit(["config", "user.email", "tester@example.com"], dir);
  runGit(["config", "user.name", "Tester"], dir);
  fs.mkdirSync(path.join(dir, "docs", "adr"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "docs", "adr", "0001-initial.md"),
    "# ADR-0001: Initial\n",
    "utf8",
  );
  runGit(["add", "."], dir);
  runGit(["commit", "-m", "initial"], dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("@fellow/cli core workflow engine", () => {
  it("validates transitions via XState v5 and rejects invalid events", () => {
    const repo = createTempRepo();
    const started = startWorkflow(repo, "builtin:spec-and-decision");

    expect(started.state.currentState).toBe("context_check");
    expect(started.state.isFinal).toBe(false);
    expect(started.blocked).toBe(false);
    expect(started.availableEvents).toEqual(["NEXT", "FEATURE", "SKIP_SPEC"]);

    const invalid = advanceWorkflow(repo, "VERIFY");
    expect(invalid.blocked).toBe(true);
    expect(invalid.state.currentState).toBe("context_check");
    expect(invalid.message).toContain("VERIFY");

    // 이벤트 생략 시 허용 이벤트가 여러 개면 차단하고 안내한다.
    const ambiguous = advanceWorkflow(repo);
    expect(ambiguous.blocked).toBe(true);
    expect(ambiguous.state.currentState).toBe("context_check");

    // spec_agree 상태는 허용 이벤트가 NEXT 1개뿐이므로 생략 시 자동 선택된다.
    const toSpec = advanceWorkflow(repo, "NEXT");
    expect(toSpec.blocked).toBe(false);
    expect(toSpec.state.currentState).toBe("spec_agree");

    const toImpl = advanceWorkflow(repo);
    expect(toImpl.blocked).toBe(false);
    expect(toImpl.state.currentState).toBe("implement");
  });

  it("copies onEnter template idempotently without overwriting user edits", () => {
    const repo = createTempRepo();
    startWorkflow(repo, "builtin:spec-and-decision");

    const specStep = advanceWorkflow(repo, "FEATURE");
    expect(specStep.blocked).toBe(false);
    expect(specStep.copiedTemplates).toEqual(["docs/specs/draft-spec.md"]);

    const draftPath = path.join(repo, "docs", "specs", "draft-spec.md");
    expect(fs.existsSync(draftPath)).toBe(true);

    // 사용자가 초안을 수정한 뒤 다시 진입해도 덮어쓰지 않는다.
    fs.writeFileSync(draftPath, "# Custom User Spec\n", "utf8");
    startWorkflow(repo, "builtin:spec-and-decision");
    const specAgain = advanceWorkflow(repo, "FEATURE");
    expect(specAgain.copiedTemplates).toEqual([]);
    expect(fs.readFileSync(draftPath, "utf8")).toBe("# Custom User Spec\n");
  });

  it("adrImmutable blocks edits to committed ADRs while allowing new ADR files", () => {
    const repo = createTempRepo();
    startWorkflow(repo, "builtin:spec-and-decision");
    advanceWorkflow(repo, "SKIP_SPEC");

    // 새 untracked ADR 추가는 허용한다.
    const newAdrPath = path.join(repo, "docs", "adr", "0002-new-decision.md");
    fs.writeFileSync(newAdrPath, "# ADR-0002: New\n", "utf8");
    const allowedCheck = verifyWorkflow(repo);
    expect(allowedCheck.blocked).toBe(false);
    expect(allowedCheck.state.isFinal).toBe(true);

    // 커밋된 ADR 수정은 차단한다.
    startWorkflow(repo, "builtin:spec-and-decision");
    advanceWorkflow(repo, "SKIP_SPEC");
    const committedAdr = path.join(repo, "docs", "adr", "0001-initial.md");
    fs.appendFileSync(committedAdr, "modified line\n", "utf8");

    const blockedCheck = verifyWorkflow(repo);
    expect(blockedCheck.blocked).toBe(true);
    expect(blockedCheck.state.isFinal).toBe(false);
    const adrGuard = blockedCheck.guards.find((g) => g.type === "adrImmutable");
    expect(adrGuard?.passed).toBe(false);
    expect(adrGuard?.guideOnFail).toBe("guides/adr-rules.md");

    // 원복 후 다시 verify하면 통과한다.
    runGit(["restore", "docs/adr/0001-initial.md"], repo);
    const passedAgain = verifyWorkflow(repo);
    expect(passedAgain.blocked).toBe(false);
    expect(passedAgain.state.currentState).toBe("verified");
    expect(getWorkflowStatus(repo)?.isFinal).toBe(true);
  });

  it("noSecretMatch blocks leaked token patterns without printing raw value", () => {
    const repo = createTempRepo();
    startWorkflow(repo, "builtin:spec-and-decision");
    advanceWorkflow(repo, "SKIP_SPEC");

    const fakeToken = ["fellow", "pat", "unitTestSecret12345"].join("_");
    fs.writeFileSync(path.join(repo, "leak.txt"), `TOKEN=${fakeToken}\n`, "utf8");

    const blocked = verifyWorkflow(repo);
    expect(blocked.blocked).toBe(true);
    const secretGuard = blocked.guards.find((g) => g.type === "noSecretMatch");
    expect(secretGuard?.passed).toBe(false);
    expect(secretGuard?.message).not.toContain(fakeToken);
    expect(secretGuard?.message).toContain("leak.txt:1");
  });

  it("injects guides conditionally based on git diff paths", () => {
    const repo = createTempRepo();
    const initial = startWorkflow(repo, "builtin:spec-and-decision");
    expect(initial.guides.map((g) => g.file)).toEqual(["guides/context-check.md"]);

    // docs/** 변경 시 adr-rules.md 조건부 주입
    fs.writeFileSync(path.join(repo, "docs", "notes.md"), "note\n", "utf8");
    const implStep = advanceWorkflow(repo, "SKIP_SPEC");
    const files = implStep.guides.map((g) => g.file);
    expect(files).toContain("guides/verify-checklist.md");
    expect(files).toContain("guides/adr-rules.md");
    expect(files).not.toContain("guides/context-check.md");

    // server/** 변경 시 context-check.md 추가 주입
    fs.mkdirSync(path.join(repo, "server"), { recursive: true });
    fs.writeFileSync(path.join(repo, "server", "app.ts"), "export const ok = true;\n", "utf8");
    const verifyFailOrPass = evaluateGuards(repo, []);
    expect(verifyFailOrPass).toEqual([]);

    const pack = resolveSinglePack(
      repo,
      { version: 1, sources: [], uses: ["builtin:spec-and-decision"] },
      "builtin:spec-and-decision",
    );
    const flow = loadFlowDefinition(pack.flowPath);
    const guides = collectGuidesForState(
      repo,
      pack,
      flow.states.implement!,
      { version: 1, sources: [], uses: ["builtin:spec-and-decision"] },
    );
    expect(guides.map((g) => g.file)).toContain("guides/context-check.md");
  });

  it("applies multi-source local pack precedence and project localOverrides priority", () => {
    const repo = createTempRepo();
    const teamPackDir = path.join(repo, "packs", "team-override");
    fs.mkdirSync(path.join(teamPackDir, "guides"), { recursive: true });
    fs.writeFileSync(
      path.join(teamPackDir, "flow.yml"),
      stringifyYaml({
        id: "team-override",
        name: "Team Override",
        version: "1.0.0",
        initial: "context_check",
        states: {
          context_check: {
            description: "team pack",
            guides: ["guides/context-check.md"],
            type: "final",
          },
        },
      }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(teamPackDir, "guides", "context-check.md"),
      "# Team Context Guide\n",
      "utf8",
    );

    fs.mkdirSync(path.join(repo, "rules"), { recursive: true });
    fs.writeFileSync(
      path.join(repo, "rules", "context-check.md"),
      "# Repo Local Override Guide\n",
      "utf8",
    );
    fs.writeFileSync(
      path.join(repo, "rules", "extra-project-rule.md"),
      "# Extra Repo Rule\n",
      "utf8",
    );

    writeDefaultFellowConfig(repo);
    const configPath = path.join(repo, ".fellow", "config.yml");
    fs.writeFileSync(
      configPath,
      stringifyYaml({
        version: 1,
        sources: [],
        uses: ["builtin:spec-and-decision", "local:./packs/team-override"],
        localOverrides: ["rules/*.md"],
      }),
      "utf8",
    );

    // 1) localOverrides 없이 팀 팩 우선순위 확인
    const basePack = resolveSinglePack(
      repo,
      { version: 1, sources: [], uses: ["builtin:spec-and-decision"] },
      "builtin:spec-and-decision",
    );
    const teamPack = resolveSinglePack(
      repo,
      { version: 1, sources: [], uses: ["local:./packs/team-override"] },
      "local:./packs/team-override",
    );
    const flow = loadFlowDefinition(basePack.flowPath);
    const teamMerged = collectGuidesForState(
      repo,
      basePack,
      flow.states.context_check!,
      { version: 1, sources: [], uses: [] },
      { extraPacks: [teamPack] },
    );
    expect(teamMerged).toHaveLength(1);
    expect(teamMerged[0]?.source).toBe("local:./packs/team-override");
    expect(teamMerged[0]?.content).toContain("Team Context Guide");
    expect(teamMerged[0]?.isOverride).toBe(true);

    // 2) 프로젝트 localOverrides가 팀 팩보다도 우선하며 추가 규칙도 주입된다.
    const started = startWorkflow(repo, "builtin:spec-and-decision");
    const overridden = started.guides.find((g) => g.file.endsWith("context-check.md"));
    const extra = started.guides.find((g) => g.file.endsWith("extra-project-rule.md"));
    expect(overridden?.source).toBe("localOverrides");
    expect(overridden?.content).toContain("Repo Local Override Guide");
    expect(overridden?.isOverride).toBe(true);
    expect(extra?.source).toBe("localOverrides");
    expect(extra?.content).toContain("Extra Repo Rule");
  });

  it("does not let earlier builtin pack override when starting a later local pack directly", () => {
    const repo = createTempRepo();
    const teamPackDir = path.join(repo, "packs", "team-direct");
    fs.mkdirSync(path.join(teamPackDir, "guides"), { recursive: true });
    fs.writeFileSync(
      path.join(teamPackDir, "flow.yml"),
      stringifyYaml({
        id: "team-direct",
        name: "Team Direct",
        version: "1.0.0",
        initial: "context_check",
        states: {
          context_check: {
            description: "team direct pack",
            guides: ["guides/context-check.md"],
            type: "final",
          },
        },
      }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(teamPackDir, "guides", "context-check.md"),
      "# Team Direct Guide\n",
      "utf8",
    );

    // Case 1: uses에 builtin만 있을 때 local 팩을 직접 start해도 builtin으로 덮이지 않는다.
    fs.mkdirSync(path.join(repo, ".fellow"), { recursive: true });
    fs.writeFileSync(
      path.join(repo, ".fellow", "config.yml"),
      stringifyYaml({
        version: 1,
        sources: [],
        uses: ["builtin:spec-and-decision"],
        localOverrides: [],
      }),
      "utf8",
    );
    const directSingle = startWorkflow(repo, "local:./packs/team-direct");
    expect(directSingle.guides).toHaveLength(1);
    expect(directSingle.guides[0]?.source).toBe("local:./packs/team-direct");
    expect(directSingle.guides[0]?.content).toContain("Team Direct Guide");

    // Case 2: uses가 [builtin, local]일 때 local 팩을 직접 start해도 builtin으로 덮이지 않는다.
    fs.writeFileSync(
      path.join(repo, ".fellow", "config.yml"),
      stringifyYaml({
        version: 1,
        sources: [],
        uses: ["builtin:spec-and-decision", "local:./packs/team-direct"],
        localOverrides: [],
      }),
      "utf8",
    );
    const directListed = startWorkflow(repo, "local:./packs/team-direct");
    expect(directListed.guides).toHaveLength(1);
    expect(directListed.guides[0]?.source).toBe("local:./packs/team-direct");
    expect(directListed.guides[0]?.content).toContain("Team Direct Guide");

    // Case 3: 같은 uses에서 builtin을 start하면 뒤의 local 팩이 override 한다.
    const baseStarted = startWorkflow(repo, "builtin:spec-and-decision");
    const overridden = baseStarted.guides.find((g) => g.file.endsWith("context-check.md"));
    expect(overridden?.source).toBe("local:./packs/team-direct");
    expect(overridden?.content).toContain("Team Direct Guide");
    expect(overridden?.isOverride).toBe(true);
  });

  it("evaluates specUpdated, fileExists, command, and evidenceRequired guards", () => {
    const repo = createTempRepo();
    fs.writeFileSync(path.join(repo, "marker.txt"), "ok\n", "utf8");

    const results = evaluateGuards(
      repo,
      [
        { id: "spec", type: "specUpdated", dir: "docs/specs" },
        { id: "file-ok", type: "fileExists", path: "marker.txt" },
        { id: "file-miss", type: "fileExists", paths: ["missing.txt"] },
        { id: "cmd-ok", type: "command", cmd: "node -e \"process.exit(0)\"" },
        { id: "ev-miss", type: "evidenceRequired", key: "testReport" },
        { id: "ev-ok", type: "evidenceRequired", key: "ticket" },
      ],
      { evidence: { ticket: "FELLOW-1" } },
    );

    const byId = Object.fromEntries(results.map((r) => [r.id, r]));
    expect(byId.spec?.passed).toBe(false);
    expect(byId["file-ok"]?.passed).toBe(true);
    expect(byId["file-miss"]?.passed).toBe(false);
    expect(byId["cmd-ok"]?.passed).toBe(true);
    expect(byId["ev-miss"]?.passed).toBe(false);
    expect(byId["ev-ok"]?.passed).toBe(true);
  });
});
