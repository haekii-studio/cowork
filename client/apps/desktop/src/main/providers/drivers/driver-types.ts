import type {
  LocalProviderAuthMethod,
  LocalProviderKind,
  LocalProviderLoginState,
  LocalProviderModelOption,
  LocalProviderRunTurnRequest,
  LocalProviderStatus,
  LocalProviderTurnEvent,
} from "@cowork/desktop-contract";
import type { StoredProviderInstance } from "../provider-store.js";

export interface ProviderProbeResult {
  status: LocalProviderStatus;
  version: string | null;
  minVersion: string | null;
  authLabel: string | null;
  statusMessage: string | null;
  cliLoginHint: string | null;
  models: LocalProviderModelOption[];
}

export interface ApprovalRequestInput {
  runId: string;
  toolName: string;
  title: string;
  summary: string;
  inputPreview: string | null;
  allowSession: boolean;
  signal?: AbortSignal;
}

export type ApprovalDecision = "approve" | "approve_session" | "reject";

export interface ApprovalGate {
  requestApproval(input: ApprovalRequestInput): Promise<ApprovalDecision>;
}

export interface LoginFlowContext {
  instance: StoredProviderInstance;
  flowId: string;
  method?: LocalProviderAuthMethod;
  apiKey?: string;
  onState: (state: LocalProviderLoginState) => void;
  onAuthenticated: () => Promise<void>;
}

export interface ActiveLoginHandle {
  submitInput(value: string): Promise<LocalProviderLoginState>;
  cancel(): Promise<void>;
}

export interface RunTurnContext {
  instance: StoredProviderInstance;
  request: LocalProviderRunTurnRequest;
  signal: AbortSignal;
  approvalGate: ApprovalGate;
  emit: (event: LocalProviderTurnEvent) => void;
}

export interface LocalProviderDriver {
  readonly kind: LocalProviderKind;
  readonly minVersion: string | null;
  readonly defaultModels: ReadonlyArray<LocalProviderModelOption>;
  probe(instance: StoredProviderInstance, options?: { force?: boolean }): Promise<ProviderProbeResult>;
  startLogin(ctx: LoginFlowContext): Promise<ActiveLoginHandle>;
  runTurn(ctx: RunTurnContext): Promise<void>;
  prepareForUpdate?(): Promise<void>;
  dispose(): Promise<void>;
}

interface ParsedSemver {
  core: [number, number, number];
  prerelease: string[];
}

function parseSemver(raw: string): ParsedSemver | null {
  const clean = raw.trim().replace(/^v/i, "").split("+")[0] ?? "";
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(clean);
  if (!match) return null;
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ? match[4].split(".") : [],
  };
}

/**
 * semver 전체(major.minor.patch + 프리릴리즈) 비교.
 * 정식판(프리릴리즈 없음)은 같은 core의 프리릴리즈보다 높게 평가됩니다.
 */
export function compareSemver(left: string, right: string): number | null {
  const a = parseSemver(left);
  const b = parseSemver(right);
  if (!a || !b) return null;
  for (let i = 0; i < 3; i += 1) {
    if (a.core[i]! !== b.core[i]!) return a.core[i]! - b.core[i]!;
  }
  const aPre = a.prerelease;
  const bPre = b.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;
  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i += 1) {
    const ai = aPre[i];
    const bi = bPre[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    const aNum = /^\d+$/.test(ai);
    const bNum = /^\d+$/.test(bi);
    if (aNum && bNum) {
      const diff = Number(ai) - Number(bi);
      if (diff !== 0) return diff;
    } else if (aNum !== bNum) {
      return aNum ? -1 : 1;
    } else if (ai !== bi) {
      return ai < bi ? -1 : 1;
    }
  }
  return 0;
}

/**
 * semver major.minor.patch 비교(프리릴리즈 접미사 제거 기준).
 */
export function compareSemverCore(left: string, right: string): number | null {
  const parse = (raw: string): [number, number, number] | null => {
    const clean = raw.trim().replace(/^v/i, "").split(/[-+]/)[0] ?? "";
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(clean);
    if (!match) return null;
    return [Number(match[1]), Number(match[2]), Number(match[3])];
  };
  const a = parse(left);
  const b = parse(right);
  if (!a || !b) return null;
  for (let i = 0; i < 3; i += 1) {
    if (a[i]! !== b[i]!) return a[i]! - b[i]!;
  }
  return 0;
}

/**
 * 이전 대화 기록을 단일 프롬프트 문맥으로 직렬화합니다.
 */
export function formatHistoryPrefix(
  history: ReadonlyArray<{ role: "user" | "assistant"; content: string }>,
): string {
  if (history.length === 0) return "";
  const lines = history.map((entry) =>
    entry.role === "user" ? `[사용자] ${entry.content}` : `[이전 응답] ${entry.content}`,
  );
  return `아래는 이전 대화 맥락입니다. 참고하여 최신 요청에 답하세요.\n${lines.join("\n\n")}\n\n---\n\n`;
}

export function truncatePreview(value: unknown, maxLen = 600): string {
  let raw: string;
  if (typeof value === "string") {
    raw = value;
  } else {
    try {
      raw = JSON.stringify(value);
    } catch {
      raw = String(value);
    }
  }
  return raw.length > maxLen ? `${raw.slice(0, maxLen)}…` : raw;
}
