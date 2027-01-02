import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createActor, createMachine } from "xstate";
import { loadFellowConfig } from "./config.js";
import {
  loadFlowDefinition,
  type FlowDefinition,
  type FlowStateDef,
} from "./flow-schema.js";
import { evaluateGuards, type GuardResult } from "./guards.js";
import { collectGuidesForState, type InjectedGuide } from "./guide-injector.js";
import {
  resolvePacks,
  resolveSinglePack,
  type ResolvedPack,
} from "./source-resolver.js";
import { getChangedFiles, normalizePosixPath } from "../infra/git.js";

export interface TransitionLogEntry {
  at: string;
  event: string;
  from: string;
  to: string;
  scope?: string;
}

export interface RunState {
  runId: string;
  packRef: string;
  packName: string;
  flowId: string;
  currentState: string;
  isFinal: boolean;
  quickMode: boolean;
  startedAt: string;
  updatedAt: string;
  scope?: string;
  evidence: Record<string, unknown>;
  lastGuards: GuardResult[];
  copiedTemplates: string[];
  history: TransitionLogEntry[];
}

export interface StepOutput {
  state: RunState;
  description: string;
  availableEvents: string[];
  guides: InjectedGuide[];
  guards: GuardResult[];
  copiedTemplates: string[];
  blocked: boolean;
  message?: string;
}

export interface RunnerOptions {
  quick?: boolean;
  scope?: string;
  cacheDir?: string;
  offline?: boolean;
  skipCommands?: boolean;
}

export function getStateFilePath(repoRoot: string): string {
  return path.join(repoRoot, ".fellow", "state.json");
}

function saveRunState(repoRoot: string, state: RunState): void {
  const filePath = getStateFilePath(repoRoot);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

export function getWorkflowStatus(repoRoot: string): RunState | null {
  const filePath = getStateFilePath(repoRoot);
  if (!fs.existsSync(filePath)) {
    return null;
  }
  const raw = fs.readFileSync(filePath, "utf8");
  return JSON.parse(raw) as RunState;
}

/**
 * 선언형 `FlowDefinition`을 XState v5 상태 머신으로 컴파일한다.
 */
function compileFlowMachine(flow: FlowDefinition) {
  const statesConfig: Record<string, Record<string, unknown>> = {};

  for (const [stateName, stateDef] of Object.entries(flow.states)) {
    if (stateDef.type === "final") {
      statesConfig[stateName] = { type: "final" };
      continue;
    }

    const onConfig: Record<string, { target: string }> = {};
    for (const [eventName, transition] of Object.entries(stateDef.on ?? {})) {
      onConfig[eventName] = { target: transition.target };
    }
    statesConfig[stateName] = { on: onConfig };
  }

  return createMachine({
    id: flow.id,
    initial: flow.initial,
    states: statesConfig as never,
  });
}

function getAvailableEvents(stateDef: FlowStateDef): string[] {
  if (stateDef.type === "final" || !stateDef.on) {
    return [];
  }
  return Object.keys(stateDef.on);
}

function copyTemplatesForState(
  repoRoot: string,
  pack: ResolvedPack,
  stateDef: FlowStateDef,
): string[] {
  const copied: string[] = [];
  const entries = stateDef.onEnter?.copyTemplates ?? [];
  const resolvedRepoRoot = path.resolve(repoRoot);
  const resolvedPackRoot = path.resolve(pack.rootDir);

  for (const tpl of entries) {
    const srcCandidate = path.resolve(pack.rootDir, tpl.from);
    if (!srcCandidate.startsWith(`${resolvedPackRoot}${path.sep}`)) {
      throw new Error(`허용되지 않는 템플릿 원본 경로입니다: ${tpl.from}`);
    }
    const srcPath = fs.existsSync(srcCandidate)
      ? srcCandidate
      : path.resolve(pack.templatesDir, path.basename(tpl.from));
    if (!fs.existsSync(srcPath)) {
      throw new Error(`템플릿 파일을 찾을 수 없습니다: ${tpl.from} (${srcPath})`);
    }

    const destPath = path.resolve(repoRoot, tpl.to);
    if (!destPath.startsWith(`${resolvedRepoRoot}${path.sep}`)) {
      throw new Error(`저장소 외부를 향하는 템플릿 대상 경로입니다: ${tpl.to}`);
    }

    // 기존 사용자 파일은 절대 덮어쓰지 않는다 (멱등성).
    if (fs.existsSync(destPath)) {
      continue;
    }

    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.copyFileSync(srcPath, destPath);
    copied.push(normalizePosixPath(tpl.to));
  }

  return copied;
}

function resolvePackContext(
  repoRoot: string,
  packRef: string,
  opts?: { cacheDir?: string; offline?: boolean },
) {
  const config = loadFellowConfig(repoRoot);
  const pack = resolveSinglePack(repoRoot, config, packRef, opts);
  const allPacks = resolvePacks(repoRoot, config, { ...opts, packRef });
  const packIndex = allPacks.findIndex((p) => p.rootDir === pack.rootDir);
  // 현재 팩보다 뒤(높은 우선순위)에 선언된 팩만 override 대상으로 전달한다.
  const extraPacks = packIndex >= 0 ? allPacks.slice(packIndex + 1) : [];
  const flow = loadFlowDefinition(pack.flowPath);
  const machine = compileFlowMachine(flow);
  return { config, pack, extraPacks, flow, machine };
}

function requireCurrentRun(repoRoot: string): RunState {
  const state = getWorkflowStatus(repoRoot);
  if (!state) {
    throw new Error(
      "실행 중인 워크플로우가 없습니다. 먼저 `fellow start <pack>`을 실행하세요.",
    );
  }
  return state;
}

function buildStepOutput(
  repoRoot: string,
  runState: RunState,
  pack: ResolvedPack,
  extraPacks: ResolvedPack[],
  flow: FlowDefinition,
  config: ReturnType<typeof loadFellowConfig>,
  guards: GuardResult[],
  copiedTemplates: string[],
  blocked: boolean,
  message?: string,
): StepOutput {
  const stateDef = flow.states[runState.currentState];
  if (!stateDef) {
    throw new Error(`상태 정의를 찾을 수 없습니다: ${runState.currentState}`);
  }
  const changedFiles = getChangedFiles(repoRoot);
  const guides = collectGuidesForState(repoRoot, pack, stateDef, config, {
    changedFiles,
    extraPacks,
  });

  const output: StepOutput = {
    state: runState,
    description: stateDef.description,
    availableEvents: getAvailableEvents(stateDef),
    guides,
    guards,
    copiedTemplates,
    blocked,
  };
  if (message) {
    output.message = message;
  }
  return output;
}

/**
 * 지정한 팩으로 XState 워크플로우를 시작하고 `.fellow/state.json`에 초기 상태를 저장한다.
 */
export function startWorkflow(
  repoRoot: string,
  packRef: string,
  opts: { quick?: boolean; cacheDir?: string; offline?: boolean } = {},
): StepOutput {
  const { config, pack, extraPacks, flow, machine } = resolvePackContext(
    repoRoot,
    packRef,
    opts,
  );

  const actor = createActor(machine);
  actor.start();
  const snapshot = actor.getSnapshot();
  const currentState = String(snapshot.value);
  const stateDef = flow.states[currentState];
  if (!stateDef) {
    throw new Error(`초기 상태 정의를 찾을 수 없습니다: ${currentState}`);
  }

  const copiedTemplates = copyTemplatesForState(repoRoot, pack, stateDef);
  const now = new Date().toISOString();
  const runState: RunState = {
    runId: crypto.randomUUID(),
    packRef: pack.ref,
    packName: pack.packName,
    flowId: flow.id,
    currentState,
    isFinal: stateDef.type === "final" || snapshot.status === "done",
    quickMode: Boolean(opts.quick),
    startedAt: now,
    updatedAt: now,
    evidence: {},
    lastGuards: [],
    copiedTemplates: [...copiedTemplates],
    history: [
      {
        at: now,
        event: "START",
        from: "",
        to: currentState,
      },
    ],
  };

  saveRunState(repoRoot, runState);

  return buildStepOutput(
    repoRoot,
    runState,
    pack,
    extraPacks,
    flow,
    config,
    [],
    copiedTemplates,
    false,
  );
}

/**
 * 현재 XState 상태에서 이벤트로 전이한다.
 * 이벤트가 생략되고 허용 이벤트가 정확히 1개면 자동 선택한다.
 */
export function advanceWorkflow(
  repoRoot: string,
  event?: string,
  evidence?: Record<string, unknown>,
  opts: { scope?: string; cacheDir?: string; offline?: boolean; skipCommands?: boolean } = {},
): StepOutput {
  const runState = requireCurrentRun(repoRoot);
  const { config, pack, extraPacks, flow, machine } = resolvePackContext(
    repoRoot,
    runState.packRef,
    opts,
  );

  const currentDef = flow.states[runState.currentState];
  if (!currentDef) {
    throw new Error(`현재 상태 정의를 찾을 수 없습니다: ${runState.currentState}`);
  }

  const mergedEvidence = { ...runState.evidence, ...(evidence ?? {}) };
  if (evidence && Object.keys(evidence).length > 0) {
    runState.evidence = mergedEvidence;
  }
  if (opts.scope) {
    runState.scope = opts.scope;
  }

  const available = getAvailableEvents(currentDef);
  if (runState.isFinal || currentDef.type === "final") {
    return buildStepOutput(
      repoRoot,
      runState,
      pack,
      extraPacks,
      flow,
      config,
      runState.lastGuards,
      [],
      true,
      `워크플로우가 이미 최종 상태(${runState.currentState})에 도달했습니다.`,
    );
  }

  const chosenEvent = event ?? (available.length === 1 ? available[0] : undefined);
  if (!chosenEvent) {
    return buildStepOutput(
      repoRoot,
      runState,
      pack,
      extraPacks,
      flow,
      config,
      runState.lastGuards,
      [],
      true,
      `이벤트를 지정하세요. 허용 이벤트: ${available.join(", ") || "(없음)"}`,
    );
  }

  // XState v5 스냅샷 복원 후 전이 가능 여부를 검증한다.
  const restoredSnapshot = machine.resolveState({
    value: runState.currentState as never,
    context: undefined as never,
  });
  const actor = createActor(machine, { snapshot: restoredSnapshot });
  actor.start();

  const transitionDef = currentDef.on?.[chosenEvent];
  if (!transitionDef || !actor.getSnapshot().can({ type: chosenEvent } as never)) {
    return buildStepOutput(
      repoRoot,
      runState,
      pack,
      extraPacks,
      flow,
      config,
      runState.lastGuards,
      [],
      true,
      `허용되지 않은 이벤트 '${chosenEvent}' (현재 상태: ${runState.currentState}, 허용: ${available.join(", ") || "없음"})`,
    );
  }

  // 전이에 연결된 가드를 먼저 평가한다.
  const transitionGuards = transitionDef.guards ?? [];
  const changedFiles = getChangedFiles(repoRoot);
  const guardResults = evaluateGuards(repoRoot, transitionGuards, {
    evidence: mergedEvidence,
    changedFiles,
    pack,
    skipCommands: opts.skipCommands,
  });
  const failed = guardResults.filter((g) => !g.passed);

  const now = new Date().toISOString();
  runState.updatedAt = now;
  runState.lastGuards = guardResults;

  if (failed.length > 0) {
    saveRunState(repoRoot, runState);
    return buildStepOutput(
      repoRoot,
      runState,
      pack,
      extraPacks,
      flow,
      config,
      guardResults,
      [],
      true,
      `가드 검증 실패 (${failed.length}건): ${failed.map((g) => g.id).join(", ")}`,
    );
  }

  const fromState = runState.currentState;
  actor.send({ type: chosenEvent } as never);
  const nextSnapshot = actor.getSnapshot();
  const nextState = String(nextSnapshot.value);
  const nextDef = flow.states[nextState];
  if (!nextDef) {
    throw new Error(`전이 대상 상태 정의를 찾을 수 없습니다: ${nextState}`);
  }

  const copiedTemplates = copyTemplatesForState(repoRoot, pack, nextDef);
  runState.currentState = nextState;
  runState.isFinal = nextDef.type === "final" || nextSnapshot.status === "done";
  for (const tplPath of copiedTemplates) {
    if (!runState.copiedTemplates.includes(tplPath)) {
      runState.copiedTemplates.push(tplPath);
    }
  }
  runState.history.push({
    at: now,
    event: chosenEvent,
    from: fromState,
    to: nextState,
    ...(opts.scope ? { scope: opts.scope } : {}),
  });

  saveRunState(repoRoot, runState);

  return buildStepOutput(
    repoRoot,
    runState,
    pack,
    extraPacks,
    flow,
    config,
    guardResults,
    copiedTemplates,
    false,
  );
}

/**
 * 현재 상태의 가드 또는 최종 상태로 향하는 검증 이벤트(`VERIFY` 등)의 가드를 실행하고,
 * 모두 통과하면 최종 상태로 전이한다.
 */
export function verifyWorkflow(
  repoRoot: string,
  opts: { cacheDir?: string; offline?: boolean; skipCommands?: boolean } = {},
): StepOutput {
  const runState = requireCurrentRun(repoRoot);
  const { config, pack, extraPacks, flow, machine } = resolvePackContext(
    repoRoot,
    runState.packRef,
    opts,
  );

  const currentDef = flow.states[runState.currentState];
  if (!currentDef) {
    throw new Error(`현재 상태 정의를 찾을 수 없습니다: ${runState.currentState}`);
  }

  const verifyEventName =
    currentDef.on?.VERIFY
      ? "VERIFY"
      : Object.entries(currentDef.on ?? {}).find(
          ([, tr]) => flow.states[tr.target]?.type === "final",
        )?.[0];

  const transitionGuards = verifyEventName
    ? (currentDef.on?.[verifyEventName]?.guards ?? [])
    : [];
  const stateGuards = currentDef.guards ?? [];

  // 상태 가드와 검증 전이 가드를 합치되 동일 id는 중복 평가하지 않는다.
  const seenIds = new Set<string>();
  const combinedGuards = [...stateGuards, ...transitionGuards].filter((g, idx) => {
    const key = g.id ?? `${g.type}-${idx}`;
    if (seenIds.has(key)) return false;
    seenIds.add(key);
    return true;
  });

  const changedFiles = getChangedFiles(repoRoot);
  const guardResults = evaluateGuards(repoRoot, combinedGuards, {
    evidence: runState.evidence,
    changedFiles,
    pack,
    skipCommands: opts.skipCommands,
  });
  const failed = guardResults.filter((g) => !g.passed);

  const now = new Date().toISOString();
  runState.updatedAt = now;
  runState.lastGuards = guardResults;

  if (failed.length > 0) {
    saveRunState(repoRoot, runState);
    return buildStepOutput(
      repoRoot,
      runState,
      pack,
      extraPacks,
      flow,
      config,
      guardResults,
      [],
      true,
      `검증 실패 (${failed.length}건): ${failed.map((g) => g.id).join(", ")}`,
    );
  }

  let copiedTemplates: string[] = [];
  if (!runState.isFinal && verifyEventName) {
    const restoredSnapshot = machine.resolveState({
      value: runState.currentState as never,
      context: undefined as never,
    });
    const actor = createActor(machine, { snapshot: restoredSnapshot });
    actor.start();

    if (actor.getSnapshot().can({ type: verifyEventName } as never)) {
      const fromState = runState.currentState;
      actor.send({ type: verifyEventName } as never);
      const nextSnapshot = actor.getSnapshot();
      const nextState = String(nextSnapshot.value);
      const nextDef = flow.states[nextState];
      if (nextDef) {
        copiedTemplates = copyTemplatesForState(repoRoot, pack, nextDef);
        runState.currentState = nextState;
        runState.isFinal = nextDef.type === "final" || nextSnapshot.status === "done";
        for (const tplPath of copiedTemplates) {
          if (!runState.copiedTemplates.includes(tplPath)) {
            runState.copiedTemplates.push(tplPath);
          }
        }
        runState.history.push({
          at: now,
          event: verifyEventName,
          from: fromState,
          to: nextState,
        });
      }
    }
  }

  saveRunState(repoRoot, runState);

  return buildStepOutput(
    repoRoot,
    runState,
    pack,
    extraPacks,
    flow,
    config,
    guardResults,
    copiedTemplates,
    false,
    runState.isFinal ? `검증 통과 — 최종 상태(${runState.currentState}) 완료` : "검증 통과",
  );
}
