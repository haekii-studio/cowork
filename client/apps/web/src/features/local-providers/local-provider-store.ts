import { useSyncExternalStore } from "react";
import type {
  LocalProviderLoginState,
  LocalProviderSummary,
  LocalProviderThinkingLevel,
  LocalProviderToolCallSummary,
  LocalProviderTurnEvent,
} from "@cowork/desktop-contract";
import { getHostStorageItem, setHostStorageItem } from "@/shared/lib/host-storage";
import { getDesktopBridge, isDesktopRuntime } from "@/shared/platform/runtime";

export type ComposerModelSelection =
  | { mode: "server" }
  | {
      mode: "local";
      instanceId: string;
      modelId: string;
      thinkingLevel: LocalProviderThinkingLevel | null;
    };

export interface PendingLocalApproval {
  runId: string;
  requestId: string;
  toolName: string;
  title: string;
  summary: string;
  inputPreview: string | null;
  allowSession: boolean;
}

export interface LocalTurnStreamState {
  runId: string;
  roomId: string;
  instanceId: string;
  providerKind: LocalProviderSummary["kind"];
  providerLabel: string;
  modelId: string;
  promptText: string;
  replyToMessageId: string | null;
  text: string;
  reasoning: string;
  toolCalls: LocalProviderToolCallSummary[];
  pendingApproval: PendingLocalApproval | null;
}

export interface FailedLocalSyncItem {
  runId: string;
  roomId: string;
  providerKind: LocalProviderSummary["kind"];
  providerLabel: string;
  modelId: string;
  promptText: string;
  replyText: string;
  replyToMessageId: string | null;
  toolCalls: LocalProviderToolCallSummary[];
  errorMessage: string;
}

interface StoreState {
  initialized: boolean;
  refreshing: boolean;
  /** checkedAt를 제외한 실질 상태가 바뀔 때만 항목·배열 참조가 교체됩니다. */
  providers: LocalProviderSummary[];
  loginStates: Record<string, LocalProviderLoginState>;
  streamsByRoom: Record<string, LocalTurnStreamState>;
  failedSyncsByRoom: Record<string, FailedLocalSyncItem[]>;
}

const ROOM_MODEL_SELECTION_PREFIX = "cowork:room-model-selection:";

function stripCheckedAt(summary: LocalProviderSummary): string {
  const { checkedAt: _checkedAt, ...rest } = summary;
  return JSON.stringify(rest);
}

let state: StoreState = {
  initialized: false,
  refreshing: false,
  providers: [],
  loginStates: {},
  streamsByRoom: {},
  failedSyncsByRoom: {},
};

// checkedAt 시각을 별도 스토어로 분리해 주기적 체크 시 프로바이더 목록·폼의 리렌더를 완전히 차단합니다.
let checkedAtById: Record<string, string | null> = {};
const checkedAtListeners = new Set<() => void>();
const listeners = new Set<() => void>();

function emitState(patch: Partial<StoreState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) {
    listener();
  }
}

function emitCheckedAt(): void {
  for (const listener of checkedAtListeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function subscribeCheckedAt(listener: () => void): () => void {
  checkedAtListeners.add(listener);
  return () => {
    checkedAtListeners.delete(listener);
  };
}

/**
 * 실질 상태가 변경되지 않은 인스턴스는 기존 객체 참조를 유지하고,
 * 배열 전체가 불변이면 providers 참조 자체를 교체하지 않습니다.
 */
function applyProviderSummaries(incoming: LocalProviderSummary[]): void {
  let checkedAtChanged = false;
  const nextCheckedAt: Record<string, string | null> = {};
  for (const item of incoming) {
    nextCheckedAt[item.instanceId] = item.checkedAt;
    if (checkedAtById[item.instanceId] !== item.checkedAt) {
      checkedAtChanged = true;
    }
  }
  if (Object.keys(checkedAtById).length !== incoming.length) {
    checkedAtChanged = true;
  }
  if (checkedAtChanged) {
    checkedAtById = nextCheckedAt;
    emitCheckedAt();
  }

  const prevById = new Map(state.providers.map((item) => [item.instanceId, item]));
  let listChanged = incoming.length !== state.providers.length;
  const nextList = incoming.map((item, idx) => {
    const prev = prevById.get(item.instanceId);
    if (prev && stripCheckedAt(prev) === stripCheckedAt(item)) {
      if (state.providers[idx]?.instanceId !== prev.instanceId) {
        listChanged = true;
      }
      return prev;
    }
    listChanged = true;
    return item;
  });

  if (listChanged || !state.initialized) {
    emitState({ initialized: true, providers: nextList });
  }
}

function mergeSingleProviderSummary(summary: LocalProviderSummary): void {
  const exists = state.providers.some((p) => p.instanceId === summary.instanceId);
  const next = exists
    ? state.providers.map((p) => (p.instanceId === summary.instanceId ? summary : p))
    : [...state.providers, summary];
  applyProviderSummaries(next);
}

type TurnEventObserver = (event: LocalProviderTurnEvent) => void;
const turnObservers = new Set<TurnEventObserver>();

export function addLocalTurnObserver(observer: TurnEventObserver): () => void {
  turnObservers.add(observer);
  return () => {
    turnObservers.delete(observer);
  };
}

let bridgeInitialized = false;
let cleanupBridge: (() => void) | null = null;

export function initLocalProvidersBridge(): () => void {
  if (!isDesktopRuntime()) return () => undefined;
  const bridge = getDesktopBridge();
  if (!bridge) return () => undefined;
  if (bridgeInitialized) {
    return cleanupBridge ?? (() => undefined);
  }
  bridgeInitialized = true;

  void bridge.providers
    .list()
    .then((items) => applyProviderSummaries(items))
    .catch(() => {
      emitState({ initialized: true });
    });

  const unsubStatus = bridge.providers.onStatusChanged((items) => {
    applyProviderSummaries(items);
  });

  const unsubLogin = bridge.providers.onLoginStateChanged?.((loginState) => {
    emitState({
      loginStates: {
        ...state.loginStates,
        [loginState.instanceId]: loginState,
      },
    });
  });

  const unsubTurn = bridge.providers.onTurnEvent?.((event) => {
    handleTurnEvent(event);
    for (const observer of turnObservers) {
      observer(event);
    }
  });

  cleanupBridge = () => {
    unsubStatus();
    unsubLogin?.();
    unsubTurn?.();
    bridgeInitialized = false;
    cleanupBridge = null;
  };
  return cleanupBridge;
}

function findStreamRoomByRunId(runId: string): string | null {
  for (const [roomId, stream] of Object.entries(state.streamsByRoom)) {
    if (stream.runId === runId) return roomId;
  }
  return null;
}

function handleTurnEvent(event: LocalProviderTurnEvent): void {
  const roomId = event.type === "started" ? event.roomId : findStreamRoomByRunId(event.runId);
  if (!roomId) return;
  const current = state.streamsByRoom[roomId];
  if (!current || current.runId !== event.runId) return;

  switch (event.type) {
    case "delta":
      emitState({
        streamsByRoom: {
          ...state.streamsByRoom,
          [roomId]: { ...current, text: current.text + event.text },
        },
      });
      break;
    case "reasoning":
      emitState({
        streamsByRoom: {
          ...state.streamsByRoom,
          [roomId]: { ...current, reasoning: current.reasoning + event.text },
        },
      });
      break;
    case "tool_call": {
      const exists = current.toolCalls.some((t) => t.callId === event.toolCall.callId);
      const toolCalls = exists
        ? current.toolCalls.map((t) => (t.callId === event.toolCall.callId ? event.toolCall : t))
        : [...current.toolCalls, event.toolCall];
      emitState({
        streamsByRoom: {
          ...state.streamsByRoom,
          [roomId]: { ...current, toolCalls },
        },
      });
      break;
    }
    case "approval_request":
      emitState({
        streamsByRoom: {
          ...state.streamsByRoom,
          [roomId]: {
            ...current,
            pendingApproval: {
              runId: event.runId,
              requestId: event.requestId,
              toolName: event.toolName,
              title: event.title,
              summary: event.summary,
              inputPreview: event.inputPreview,
              allowSession: event.allowSession,
            },
          },
        },
      });
      break;
    case "completed": {
      // 옵저버가 연결된 경우 낙관적 봇 메시지 삽입과 동일 틱에 clearLocalStream으로 교체해 깜박임을 막습니다.
      if (turnObservers.size > 0) {
        emitState({
          streamsByRoom: {
            ...state.streamsByRoom,
            [roomId]: {
              ...current,
              text: event.text || current.text,
              toolCalls: event.toolCalls,
              pendingApproval: null,
            },
          },
        });
        break;
      }
      const nextStreams = { ...state.streamsByRoom };
      delete nextStreams[roomId];
      emitState({ streamsByRoom: nextStreams });
      break;
    }
    case "error":
    case "cancelled": {
      const nextStreams = { ...state.streamsByRoom };
      delete nextStreams[roomId];
      emitState({ streamsByRoom: nextStreams });
      break;
    }
  }
}

export function registerLocalStreamStart(stream: LocalTurnStreamState): void {
  emitState({
    streamsByRoom: {
      ...state.streamsByRoom,
      [stream.roomId]: stream,
    },
  });
}

export function clearLocalStream(roomId: string, runId?: string): void {
  const current = state.streamsByRoom[roomId];
  if (!current || (runId && current.runId !== runId)) return;
  const nextStreams = { ...state.streamsByRoom };
  delete nextStreams[roomId];
  emitState({ streamsByRoom: nextStreams });
}

export function clearLocalStreamApproval(roomId: string): void {
  const current = state.streamsByRoom[roomId];
  if (!current) return;
  emitState({
    streamsByRoom: {
      ...state.streamsByRoom,
      [roomId]: { ...current, pendingApproval: null },
    },
  });
}

export function enqueueFailedLocalSync(item: FailedLocalSyncItem): void {
  const existing = state.failedSyncsByRoom[item.roomId] ?? [];
  const filtered = existing.filter((entry) => entry.runId !== item.runId);
  emitState({
    failedSyncsByRoom: {
      ...state.failedSyncsByRoom,
      [item.roomId]: [...filtered, item],
    },
  });
}

export function removeFailedLocalSync(roomId: string, runId: string): void {
  const existing = state.failedSyncsByRoom[roomId] ?? [];
  const next = existing.filter((entry) => entry.runId !== runId);
  emitState({
    failedSyncsByRoom: {
      ...state.failedSyncsByRoom,
      [roomId]: next,
    },
  });
}

export async function refreshLocalProviders(): Promise<LocalProviderSummary[]> {
  const bridge = getDesktopBridge();
  if (!bridge) return [];
  emitState({ refreshing: true });
  try {
    const items = await bridge.providers.refresh();
    applyProviderSummaries(items);
    return items;
  } finally {
    emitState({ refreshing: false });
  }
}

export function upsertLocalProviderSummary(summary: LocalProviderSummary): void {
  mergeSingleProviderSummary(summary);
}

export function removeLocalProviderSummary(instanceId: string): void {
  applyProviderSummaries(state.providers.filter((p) => p.instanceId !== instanceId));
}

export function useLocalProviders(): LocalProviderSummary[] {
  return useSyncExternalStore(
    subscribe,
    () => state.providers,
    () => state.providers,
  );
}

export function useLocalProvidersRefreshing(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => state.refreshing,
    () => false,
  );
}

export function useLocalProviderLoginState(instanceId: string): LocalProviderLoginState | null {
  return useSyncExternalStore(
    subscribe,
    () => state.loginStates[instanceId] ?? null,
    () => null,
  );
}

export function useLocalProviderCheckedAt(instanceId: string): string | null {
  return useSyncExternalStore(
    subscribeCheckedAt,
    () => checkedAtById[instanceId] ?? null,
    () => null,
  );
}

export function useLocalStreamForRoom(roomId: string | null): LocalTurnStreamState | null {
  return useSyncExternalStore(
    subscribe,
    () => (roomId ? state.streamsByRoom[roomId] ?? null : null),
    () => null,
  );
}

export function useFailedLocalSyncsForRoom(roomId: string | null): FailedLocalSyncItem[] {
  return useSyncExternalStore(
    subscribe,
    () => (roomId ? state.failedSyncsByRoom[roomId] ?? EMPTY_FAILED : EMPTY_FAILED),
    () => EMPTY_FAILED,
  );
}

const EMPTY_FAILED: FailedLocalSyncItem[] = [];

export function getLocalProvidersSnapshot(): LocalProviderSummary[] {
  return state.providers;
}

export function getLocalStreamSnapshot(roomId: string): LocalTurnStreamState | null {
  return state.streamsByRoom[roomId] ?? null;
}

export function loadRoomModelSelection(roomId: string): ComposerModelSelection {
  const raw = getHostStorageItem(`${ROOM_MODEL_SELECTION_PREFIX}${roomId}`);
  if (!raw) return { mode: "server" };
  try {
    const parsed = JSON.parse(raw) as Partial<ComposerModelSelection>;
    if (
      parsed.mode === "local" &&
      typeof parsed.instanceId === "string" &&
      typeof parsed.modelId === "string"
    ) {
      return {
        mode: "local",
        instanceId: parsed.instanceId,
        modelId: parsed.modelId,
        thinkingLevel: parsed.thinkingLevel ?? null,
      };
    }
  } catch {
    // 손상된 선택 캐시는 기본 서버 모델로 복구합니다.
  }
  return { mode: "server" };
}

export function saveRoomModelSelection(roomId: string, selection: ComposerModelSelection): void {
  setHostStorageItem(`${ROOM_MODEL_SELECTION_PREFIX}${roomId}`, JSON.stringify(selection));
}
