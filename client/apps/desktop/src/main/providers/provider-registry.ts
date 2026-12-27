import crypto from "node:crypto";
import type {
  LocalProviderApprovalResponse,
  LocalProviderCreateRequest,
  LocalProviderKind,
  LocalProviderLoginCancelRequest,
  LocalProviderLoginInputRequest,
  LocalProviderLoginRequest,
  LocalProviderLoginState,
  LocalProviderModelOption,
  LocalProviderRunTurnRequest,
  LocalProviderSummary,
  LocalProviderTurnEvent,
  LocalProviderUpdateRequest,
  SavedLocalMcpServer,
  SaveLocalMcpServerRequest,
} from "@cowork/desktop-contract";
import { discoverLocalMcpServers } from "../mcp/local-mcp-discovery.js";
import type { ProcessTreeTracker } from "../process/windows-job.js";
import { AntigravityProviderDriver } from "./drivers/antigravity-driver.js";
import { ClaudeProviderDriver } from "./drivers/claude-driver.js";
import { CodexProviderDriver } from "./drivers/codex-driver.js";
import type {
  ActiveLoginHandle,
  ApprovalDecision,
  ApprovalGate,
  LocalProviderDriver,
  ProviderProbeResult,
} from "./drivers/driver-types.js";
import {
  DEFAULT_AUTH_METHODS,
  DEFAULT_PROVIDER_ACCENTS,
  type ProviderStore,
  type StoredProviderInstance,
} from "./provider-store.js";

function mergeModels(
  baseModels: ReadonlyArray<LocalProviderModelOption>,
  instance: StoredProviderInstance,
): LocalProviderModelOption[] {
  const favorites = new Set(instance.favoriteModelIds);
  const hidden = new Set(instance.hiddenModelIds);
  const merged: LocalProviderModelOption[] = baseModels.map((m) => ({
    ...m,
    favorite: favorites.has(m.id),
    hidden: hidden.has(m.id),
  }));
  const seen = new Set(merged.map((m) => m.id));
  for (const customId of instance.customModels) {
    const trimmed = customId.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    merged.push({
      id: trimmed,
      name: trimmed,
      isDefault: false,
      isCustom: true,
      favorite: favorites.has(trimmed),
      hidden: hidden.has(trimmed),
      thinkingLevels: ["low", "medium", "high"],
      defaultThinking: "medium",
    });
  }
  return merged;
}

/**
 * `checkedAt`을 제외한 실질 상태 지문을 만들어, 주기적 체크에서 시각만 바뀐 경우
 * 불필요한 `providers:statusChanged` 브로드캐스트를 억제합니다.
 */
export function buildSummaryFingerprint(summaries: ReadonlyArray<LocalProviderSummary>): string {
  return JSON.stringify(
    summaries.map(({ checkedAt: _checkedAt, ...rest }) => rest),
  );
}

interface PendingApprovalEntry {
  resolve: (decision: ApprovalDecision) => void;
  cleanup: () => void;
}

export interface ProviderRegistryOptions {
  store: ProviderStore;
  tracker: ProcessTreeTracker;
  userDataDir: string;
  drivers?: Partial<Record<LocalProviderKind, LocalProviderDriver>>;
  onStatusChanged?: (summaries: LocalProviderSummary[]) => void;
  onLoginStateChanged?: (state: LocalProviderLoginState) => void;
  onTurnEvent?: (event: LocalProviderTurnEvent) => void;
}

export class ProviderRegistry {
  private readonly store: ProviderStore;
  private readonly drivers: Record<LocalProviderKind, LocalProviderDriver>;
  private readonly probeCache = new Map<string, { result: ProviderProbeResult; checkedAt: string }>();
  private readonly activeLogins = new Map<string, { flowId: string; handle: ActiveLoginHandle }>();
  private readonly activeTurns = new Map<
    string,
    { controller: AbortController; kind: LocalProviderKind }
  >();
  private readonly pendingApprovals = new Map<string, PendingApprovalEntry>();
  private readonly onStatusChanged?: (summaries: LocalProviderSummary[]) => void;
  private readonly onLoginStateChanged?: (state: LocalProviderLoginState) => void;
  private readonly onTurnEvent?: (event: LocalProviderTurnEvent) => void;
  private lastFingerprint = "";

  constructor(options: ProviderRegistryOptions) {
    this.store = options.store;
    this.onStatusChanged = options.onStatusChanged;
    this.onLoginStateChanged = options.onLoginStateChanged;
    this.onTurnEvent = options.onTurnEvent;
    this.drivers = {
      claude: options.drivers?.claude ?? new ClaudeProviderDriver(options.tracker),
      codex: options.drivers?.codex ?? new CodexProviderDriver(options.tracker),
      antigravity:
        options.drivers?.antigravity ??
        new AntigravityProviderDriver(options.tracker, options.userDataDir),
    };
  }

  private toSummary(instance: StoredProviderInstance): LocalProviderSummary {
    const cached = this.probeCache.get(instance.instanceId);
    const driver = this.drivers[instance.kind];
    const baseModels = cached?.result.models ?? driver.defaultModels;
    return {
      instanceId: instance.instanceId,
      kind: instance.kind,
      label: instance.label,
      accentColor: instance.accentColor,
      enabled: instance.enabled,
      status: cached?.result.status ?? "checking",
      version: cached?.result.version ?? null,
      statusMessage: cached?.result.statusMessage ?? null,
      checkedAt: cached?.checkedAt ?? null,
      minVersion: cached?.result.minVersion ?? driver.minVersion,
      authLabel: cached?.result.authLabel ?? null,
      cliLoginHint: cached?.result.cliLoginHint ?? null,
      binaryPath: instance.binaryPath,
      homePath: instance.homePath,
      shadowHomePath: instance.shadowHomePath,
      launchArgs: instance.launchArgs,
      authMethod: instance.authMethod,
      envKeys: Object.keys(instance.env).sort(),
      models: mergeModels(baseModels, instance),
      customModels: [...instance.customModels],
      favoriteModelIds: [...instance.favoriteModelIds],
      hiddenModelIds: [...instance.hiddenModelIds],
      isBuiltIn: instance.isBuiltIn,
    };
  }

  private emitStatusIfChanged(summaries: LocalProviderSummary[], force = false): void {
    const fingerprint = buildSummaryFingerprint(summaries);
    if (!force && fingerprint === this.lastFingerprint) {
      return;
    }
    this.lastFingerprint = fingerprint;
    this.onStatusChanged?.(summaries);
  }

  hasActiveTurnForKind(kind: LocalProviderKind): boolean {
    for (const entry of this.activeTurns.values()) {
      if (entry.kind === kind) return true;
    }
    return false;
  }

  hasAnyActiveTurn(): boolean {
    return this.activeTurns.size > 0;
  }

  async prepareForUpdate(kind: LocalProviderKind): Promise<void> {
    await this.drivers[kind].prepareForUpdate?.();
  }

  async getPrimaryInstanceByKind(kind: LocalProviderKind): Promise<StoredProviderInstance | null> {
    const instances = await this.store.listInstances();
    return (
      instances.find((inst) => inst.instanceId === kind) ??
      instances.find((inst) => inst.kind === kind) ??
      null
    );
  }

  async list(): Promise<LocalProviderSummary[]> {
    const instances = await this.store.listInstances();
    return instances.map((inst) => this.toSummary(inst));
  }

  async refresh(options?: { force?: boolean }): Promise<LocalProviderSummary[]> {
    const instances = await this.store.listInstances();
    await Promise.all(
      instances.map(async (inst) => {
        if (!inst.enabled) {
          this.probeCache.set(inst.instanceId, {
            result: {
              status: "checking",
              version: this.probeCache.get(inst.instanceId)?.result.version ?? null,
              minVersion: this.drivers[inst.kind].minVersion,
              authLabel: null,
              statusMessage: "비활성화됨",
              cliLoginHint: null,
              models: [...this.drivers[inst.kind].defaultModels],
            },
            checkedAt: new Date().toISOString(),
          });
          return;
        }
        const result = await this.drivers[inst.kind].probe(inst, { force: options?.force });
        this.probeCache.set(inst.instanceId, {
          result,
          checkedAt: new Date().toISOString(),
        });
      }),
    );
    const summaries = instances.map((inst) => this.toSummary(inst));
    this.emitStatusIfChanged(summaries, Boolean(options?.force));
    return summaries;
  }

  private async refreshSingle(instanceId: string, force = true): Promise<LocalProviderSummary> {
    const instance = await this.store.getInstance(instanceId);
    if (!instance) {
      throw new Error("등록되지 않은 로컬 프로바이더입니다.");
    }
    const result = await this.drivers[instance.kind].probe(instance, { force });
    this.probeCache.set(instanceId, {
      result,
      checkedAt: new Date().toISOString(),
    });
    const all = await this.list();
    this.emitStatusIfChanged(all, false);
    return this.toSummary(instance);
  }

  private generateInstanceId(kind: LocalProviderKind, existing: ReadonlySet<string>): string {
    if (!existing.has(kind)) return kind;
    for (let i = 2; i < 1000; i += 1) {
      const candidate = `${kind}_${i}`;
      if (!existing.has(candidate)) return candidate;
    }
    return `${kind}_${crypto.randomUUID().slice(0, 8)}`;
  }

  async create(input: LocalProviderCreateRequest): Promise<LocalProviderSummary> {
    const existingList = await this.store.listInstances();
    const existingIds = new Set(existingList.map((i) => i.instanceId));
    const instanceId = input.instanceId?.trim() || this.generateInstanceId(input.kind, existingIds);

    if (existingIds.has(instanceId)) {
      throw new Error(`이미 존재하는 인스턴스 ID입니다: ${instanceId}`);
    }

    const instance: StoredProviderInstance = {
      instanceId,
      kind: input.kind,
      label: input.label,
      accentColor: input.accentColor ?? DEFAULT_PROVIDER_ACCENTS[input.kind],
      enabled: input.enabled ?? true,
      binaryPath: input.binaryPath ?? "",
      homePath: input.homePath ?? "",
      shadowHomePath: input.shadowHomePath ?? "",
      launchArgs: input.launchArgs ?? "",
      authMethod: input.authMethod ?? DEFAULT_AUTH_METHODS[input.kind],
      env: input.env ? { ...input.env } : {},
      customModels: [],
      favoriteModelIds: [],
      hiddenModelIds: [],
      isBuiltIn: false,
    };

    await this.store.upsertInstance(instance);
    return this.refreshSingle(instanceId, true);
  }

  async update(input: LocalProviderUpdateRequest): Promise<LocalProviderSummary> {
    const existing = await this.store.getInstance(input.instanceId);
    if (!existing) {
      throw new Error("등록되지 않은 로컬 프로바이더입니다.");
    }

    const nextEnv = { ...existing.env };
    if (input.envRemoveKeys) {
      for (const key of input.envRemoveKeys) {
        delete nextEnv[key];
      }
    }
    if (input.envSet) {
      for (const [key, value] of Object.entries(input.envSet)) {
        if (value.trim().length === 0) {
          delete nextEnv[key];
        } else {
          nextEnv[key] = value;
        }
      }
    }

    const next: StoredProviderInstance = {
      ...existing,
      label: input.label ?? existing.label,
      accentColor: input.accentColor !== undefined ? input.accentColor : existing.accentColor,
      enabled: input.enabled ?? existing.enabled,
      binaryPath: input.binaryPath !== undefined ? input.binaryPath : existing.binaryPath,
      homePath: input.homePath !== undefined ? input.homePath : existing.homePath,
      shadowHomePath:
        input.shadowHomePath !== undefined ? input.shadowHomePath : existing.shadowHomePath,
      launchArgs: input.launchArgs !== undefined ? input.launchArgs : existing.launchArgs,
      authMethod: input.authMethod !== undefined ? input.authMethod : existing.authMethod,
      env: nextEnv,
      customModels: input.customModels ?? existing.customModels,
      favoriteModelIds: input.favoriteModelIds ?? existing.favoriteModelIds,
      hiddenModelIds: input.hiddenModelIds ?? existing.hiddenModelIds,
    };

    await this.store.upsertInstance(next);

    const needsReprobe =
      input.enabled !== undefined ||
      input.binaryPath !== undefined ||
      input.homePath !== undefined ||
      input.shadowHomePath !== undefined ||
      input.authMethod !== undefined ||
      input.envSet !== undefined ||
      input.envRemoveKeys !== undefined;

    if (needsReprobe) {
      return this.refreshSingle(next.instanceId, true);
    }

    const all = await this.list();
    this.emitStatusIfChanged(all, false);
    return this.toSummary(next);
  }

  async remove(instanceId: string): Promise<void> {
    const existing = await this.store.getInstance(instanceId);
    if (!existing) return;
    if (existing.isBuiltIn) {
      throw new Error("기본 내장 프로바이더는 삭제할 수 없습니다. 비활성화해 주세요.");
    }
    const activeLogin = this.activeLogins.get(instanceId);
    if (activeLogin) {
      this.activeLogins.delete(instanceId);
      await activeLogin.handle.cancel();
    }
    await this.store.deleteInstance(instanceId);
    this.probeCache.delete(instanceId);
    const all = await this.list();
    this.emitStatusIfChanged(all, true);
  }

  async startLogin(input: LocalProviderLoginRequest): Promise<LocalProviderLoginState> {
    const instance = await this.store.getInstance(input.instanceId);
    if (!instance) {
      throw new Error("등록되지 않은 로컬 프로바이더입니다.");
    }

    const prev = this.activeLogins.get(input.instanceId);
    if (prev) {
      this.activeLogins.delete(input.instanceId);
      await prev.handle.cancel();
    }

    const flowId = crypto.randomUUID();
    let latestState: LocalProviderLoginState = {
      instanceId: input.instanceId,
      flowId,
      phase: "starting",
      authorizationUrl: null,
      userCode: null,
      promptLabel: null,
      message: "로그인을 준비하고 있습니다...",
    };

    const handle = await this.drivers[instance.kind].startLogin({
      instance,
      flowId,
      method: input.method,
      apiKey: input.apiKey,
      onState: (next) => {
        latestState = next;
        if (
          next.phase === "completed" ||
          next.phase === "failed" ||
          next.phase === "cancelled"
        ) {
          if (this.activeLogins.get(input.instanceId)?.flowId === flowId) {
            this.activeLogins.delete(input.instanceId);
          }
        }
        this.onLoginStateChanged?.(next);
      },
      onAuthenticated: async () => {
        await this.refreshSingle(input.instanceId, true);
      },
    });

    if (
      latestState.phase !== "completed" &&
      latestState.phase !== "failed" &&
      latestState.phase !== "cancelled"
    ) {
      this.activeLogins.set(input.instanceId, { flowId, handle });
    }
    return latestState;
  }

  async submitLoginInput(input: LocalProviderLoginInputRequest): Promise<LocalProviderLoginState> {
    const entry = this.activeLogins.get(input.instanceId);
    if (!entry || entry.flowId !== input.flowId) {
      return {
        instanceId: input.instanceId,
        flowId: input.flowId,
        phase: "failed",
        authorizationUrl: null,
        userCode: null,
        promptLabel: null,
        message: "진행 중인 로그인 세션을 찾을 수 없습니다.",
      };
    }
    return entry.handle.submitInput(input.value);
  }

  async cancelLogin(input: LocalProviderLoginCancelRequest): Promise<LocalProviderLoginState> {
    const entry = this.activeLogins.get(input.instanceId);
    if (entry && (!input.flowId || entry.flowId === input.flowId)) {
      this.activeLogins.delete(input.instanceId);
      await entry.handle.cancel();
    }
    const cancelled: LocalProviderLoginState = {
      instanceId: input.instanceId,
      flowId: input.flowId ?? null,
      phase: "cancelled",
      authorizationUrl: null,
      userCode: null,
      promptLabel: null,
      message: "로그인이 취소되었습니다.",
    };
    this.onLoginStateChanged?.(cancelled);
    return cancelled;
  }

  async runTurn(input: LocalProviderRunTurnRequest): Promise<{ started: boolean }> {
    const instance = await this.store.getInstance(input.instanceId);
    if (!instance) {
      throw new Error("등록되지 않은 로컬 프로바이더입니다.");
    }
    if (!instance.enabled) {
      throw new Error("비활성화된 로컬 프로바이더입니다.");
    }

    const abortController = new AbortController();
    this.activeTurns.set(input.runId, { controller: abortController, kind: instance.kind });

    const approvalGate: ApprovalGate = {
      requestApproval: (req) => {
        const requestId = crypto.randomUUID();
        const key = `${req.runId}:${requestId}`;
        return new Promise<ApprovalDecision>((resolve) => {
          const onAbort = () => {
            const entry = this.pendingApprovals.get(key);
            if (entry) {
              this.pendingApprovals.delete(key);
              entry.resolve("reject");
            }
          };
          req.signal?.addEventListener("abort", onAbort, { once: true });
          abortController.signal.addEventListener("abort", onAbort, { once: true });

          this.pendingApprovals.set(key, {
            resolve,
            cleanup: () => {
              req.signal?.removeEventListener("abort", onAbort);
              abortController.signal.removeEventListener("abort", onAbort);
            },
          });

          this.onTurnEvent?.({
            type: "approval_request",
            runId: req.runId,
            requestId,
            toolName: req.toolName,
            title: req.title,
            summary: req.summary,
            inputPreview: req.inputPreview,
            allowSession: req.allowSession,
          });
        });
      },
    };

    void this.drivers[instance.kind]
      .runTurn({
        instance,
        request: input,
        signal: abortController.signal,
        approvalGate,
        emit: (event) => {
          this.onTurnEvent?.(event);
        },
      })
      .finally(() => {
        this.activeTurns.delete(input.runId);
        for (const [key, entry] of this.pendingApprovals.entries()) {
          if (key.startsWith(`${input.runId}:`)) {
            this.pendingApprovals.delete(key);
            entry.cleanup();
            entry.resolve("reject");
          }
        }
      });

    return { started: true };
  }

  cancelTurn(runId: string): void {
    const entry = this.activeTurns.get(runId);
    if (entry) {
      entry.controller.abort();
    }
  }

  respondApproval(input: LocalProviderApprovalResponse): void {
    const key = `${input.runId}:${input.requestId}`;
    const entry = this.pendingApprovals.get(key);
    if (!entry) return;
    this.pendingApprovals.delete(key);
    entry.cleanup();
    entry.resolve(input.decision);
  }

  async discoverLocalMcp() {
    const saved = await this.store.listMcpServers();
    return discoverLocalMcpServers({ savedServers: saved });
  }

  async listSavedMcp(): Promise<SavedLocalMcpServer[]> {
    return this.store.listMcpServers();
  }

  async saveMcpServer(input: SaveLocalMcpServerRequest): Promise<SavedLocalMcpServer> {
    const now = new Date().toISOString();
    const id = input.id?.trim() || crypto.randomUUID();
    const existing = (await this.store.listMcpServers()).find((s) => s.id === id);
    const server: SavedLocalMcpServer = {
      id,
      name: input.name,
      enabled: input.enabled ?? existing?.enabled ?? true,
      transport: input.transport,
      sourceAgent: input.sourceAgent ?? existing?.sourceAgent ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    return this.store.saveMcpServer(server);
  }

  async removeMcpServer(id: string): Promise<void> {
    await this.store.removeMcpServer(id);
  }

  async dispose(): Promise<void> {
    for (const entry of this.activeTurns.values()) {
      entry.controller.abort();
    }
    this.activeTurns.clear();
    await Promise.all([...this.activeLogins.values()].map((entry) => entry.handle.cancel()));
    this.activeLogins.clear();
    await Promise.all(Object.values(this.drivers).map((driver) => driver.dispose()));
  }
}
