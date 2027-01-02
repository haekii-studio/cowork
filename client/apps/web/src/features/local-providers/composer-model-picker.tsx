import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@haekii-studio/ui-react";
import type {
  LocalProviderModelOption,
  LocalProviderSummary,
  LocalProviderThinkingLevel,
} from "@fellow/desktop-contract";
import { getDesktopBridge } from "@/shared/platform/runtime";
import { Icon } from "@/shared/ui/icon";
import {
  type ComposerModelSelection,
  upsertLocalProviderSummary,
  useLocalProviders,
} from "./local-provider-store";
import { ProviderBrandIcon } from "./provider-brand-icon";

const THINKING_LABELS: Record<LocalProviderThinkingLevel, string> = {
  off: "꺼짐",
  low: "낮음",
  medium: "보통",
  high: "높음",
  xhigh: "매우 높음",
};

const DEFAULT_THINKING_LEVELS: readonly LocalProviderThinkingLevel[] = ["low", "medium", "high"];

type RailSelection = "favorites" | "server" | string;

type DisplayEntry =
  | {
      kind: "server";
      key: "server";
      label: string;
      subtitle: string;
    }
  | {
      kind: "local";
      key: string;
      provider: LocalProviderSummary;
      model: LocalProviderModelOption;
    };

function getShortModelLabel(name: string): string {
  const cleaned = name
    .replace(/^(Gemini|Claude|OpenAI|GPT)\s+/i, "")
    .trim();
  return cleaned || name;
}

function getThinkingChoices(model: LocalProviderModelOption | null): readonly LocalProviderThinkingLevel[] {
  if (!model) return [];
  return model.thinkingLevels.length > 0 ? model.thinkingLevels : DEFAULT_THINKING_LEVELS;
}

function isMacPlatform(): boolean {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform);
}

interface ComposerModelPickerProps {
  serverModelLabel: string;
  selection: ComposerModelSelection;
  disabled?: boolean;
  onSelect: (selection: ComposerModelSelection) => void;
}

/**
 * T3 Code 스타일 도킹 3열 통합 모델·프로바이더 선택기.
 * 좌측 프로바이더 아이콘 레일(슬라이딩 인디케이터) · 중앙 통합 검색 1줄 모델 목록(Ctrl+1~9 점프) · 우측 추론 강도 열.
 */
export function ComposerModelPicker({
  serverModelLabel,
  selection,
  disabled = false,
  onSelect,
}: ComposerModelPickerProps) {
  const providers = useLocalProviders();
  const wrapRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const railContentRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const effortColRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [rail, setRail] = useState<RailSelection>(
    selection.mode === "local" ? selection.instanceId : "server",
  );
  const [search, setSearch] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [indicatorTop, setIndicatorTop] = useState<number | null>(null);
  const [effortFocusTick, setEffortFocusTick] = useState(0);

  const modPrefix = useMemo(() => (isMacPlatform() ? "⌘" : "Ctrl+"), []);

  const enabledProviders = useMemo(
    () => providers.filter((p) => p.enabled),
    [providers],
  );

  const selectedLocalProvider = useMemo(
    () =>
      selection.mode === "local"
        ? enabledProviders.find((p) => p.instanceId === selection.instanceId) ?? null
        : null,
    [enabledProviders, selection],
  );

  const activeModelOption = useMemo(() => {
    if (selection.mode !== "local" || !selectedLocalProvider) return null;
    return selectedLocalProvider.models.find((m) => m.id === selection.modelId) ?? null;
  }, [selection, selectedLocalProvider]);

  const activeRailProvider = useMemo(
    () =>
      rail !== "favorites" && rail !== "server"
        ? enabledProviders.find((p) => p.instanceId === rail) ?? null
        : null,
    [enabledProviders, rail],
  );

  const isSearching = search.trim().length > 0;

  const displayEntries = useMemo<DisplayEntry[]>(() => {
    const q = search.trim().toLowerCase();
    const list: DisplayEntry[] = [];

    if (isSearching) {
      if (
        serverModelLabel.toLowerCase().includes(q) ||
        "server".includes(q) ||
        "서버".includes(q)
      ) {
        list.push({
          kind: "server",
          key: "server",
          label: serverModelLabel,
          subtitle: "Fellow 서버 기본",
        });
      }
      for (const provider of enabledProviders) {
        if (provider.status !== "ready") continue;
        for (const model of provider.models) {
          if (model.hidden) continue;
          const haystack = `${model.name} ${model.id} ${provider.label}`.toLowerCase();
          if (haystack.includes(q)) {
            list.push({
              kind: "local",
              key: `${provider.instanceId}:${model.id}`,
              provider,
              model,
            });
          }
        }
      }
      return list;
    }

    if (rail === "server") {
      list.push({
        kind: "server",
        key: "server",
        label: serverModelLabel,
        subtitle: "Fellow 서버 기본",
      });
      return list;
    }

    if (rail === "favorites") {
      for (const provider of enabledProviders) {
        if (provider.status !== "ready") continue;
        for (const model of provider.models) {
          if (!model.favorite || model.hidden) continue;
          list.push({
            kind: "local",
            key: `${provider.instanceId}:${model.id}`,
            provider,
            model,
          });
        }
      }
      return list;
    }

    if (activeRailProvider && activeRailProvider.status === "ready") {
      for (const model of activeRailProvider.models) {
        if (model.hidden) continue;
        list.push({
          kind: "local",
          key: `${activeRailProvider.instanceId}:${model.id}`,
          provider: activeRailProvider,
          model,
        });
      }
    }
    return list;
  }, [activeRailProvider, enabledProviders, isSearching, rail, search, serverModelLabel]);

  // 현재 탭/검색 결과 변경 시 하이라이트 인덱스 안전 클램핑
  const safeHighlightedIndex =
    displayEntries.length === 0
      ? -1
      : Math.min(Math.max(highlightedIndex, 0), displayEntries.length - 1);

  const highlightedEntry =
    safeHighlightedIndex >= 0 ? displayEntries[safeHighlightedIndex] ?? null : null;

  // 우측 추론 강도 열이 다룰 대상 로컬 모델 (프리뷰 & 원클릭 적용 지원)
  const targetLocal = useMemo<{
    provider: LocalProviderSummary;
    model: LocalProviderModelOption;
  } | null>(() => {
    if (highlightedEntry?.kind === "local") {
      return { provider: highlightedEntry.provider, model: highlightedEntry.model };
    }
    if (selection.mode === "local" && selectedLocalProvider && activeModelOption) {
      return { provider: selectedLocalProvider, model: activeModelOption };
    }
    const firstLocal = displayEntries.find((entry) => entry.kind === "local");
    if (firstLocal?.kind === "local") {
      return { provider: firstLocal.provider, model: firstLocal.model };
    }
    return null;
  }, [activeModelOption, displayEntries, highlightedEntry, selectedLocalProvider, selection.mode]);

  const thinkingChoices = useMemo(
    () => getThinkingChoices(targetLocal?.model ?? null),
    [targetLocal],
  );

  const currentTargetThinking: LocalProviderThinkingLevel | null = useMemo(() => {
    if (!targetLocal) return null;
    const isSelectedTarget =
      selection.mode === "local" &&
      selection.instanceId === targetLocal.provider.instanceId &&
      selection.modelId === targetLocal.model.id;
    if (isSelectedTarget) {
      return (
        selection.thinkingLevel ??
        targetLocal.model.defaultThinking ??
        thinkingChoices[0] ??
        null
      );
    }
    return targetLocal.model.defaultThinking ?? thinkingChoices[0] ?? null;
  }, [selection, targetLocal, thinkingChoices]);

  useEffect(() => {
    if (effortFocusTick === 0 || !open) return;
    const raf = window.requestAnimationFrame(() => {
      const col = effortColRef.current;
      if (!col) return;
      const target =
        col.querySelector<HTMLButtonElement>('[data-effort-level][aria-checked="true"]') ??
        col.querySelector<HTMLButtonElement>("[data-effort-level]");
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [effortFocusTick, open]);

  const focusEffortColumn = useCallback(() => {
    setEffortFocusTick((tick) => tick + 1);
  }, []);

  const selectEntry = useCallback(
    (entry: DisplayEntry, keepOpenForEffort = true) => {
      if (entry.kind === "server") {
        onSelect({ mode: "server" });
        setOpen(false);
        return;
      }
      const existingThinking =
        selection.mode === "local" &&
        selection.instanceId === entry.provider.instanceId &&
        selection.modelId === entry.model.id
          ? selection.thinkingLevel
          : null;
      const nextThinking =
        existingThinking ?? entry.model.defaultThinking ?? getThinkingChoices(entry.model)[0] ?? null;
      onSelect({
        mode: "local",
        instanceId: entry.provider.instanceId,
        modelId: entry.model.id,
        thinkingLevel: nextThinking,
      });
      if (keepOpenForEffort) {
        focusEffortColumn();
      } else {
        setOpen(false);
      }
    },
    [focusEffortColumn, onSelect, selection],
  );

  const toggleFavorite = useCallback((provider: LocalProviderSummary, modelId: string) => {
    const bridge = getDesktopBridge();
    if (!bridge?.providers.update) return;
    const next = provider.favoriteModelIds.includes(modelId)
      ? provider.favoriteModelIds.filter((id) => id !== modelId)
      : [...provider.favoriteModelIds, modelId];
    void bridge.providers
      .update({ instanceId: provider.instanceId, favoriteModelIds: next })
      .then((updated) => upsertLocalProviderSummary(updated));
  }, []);

  // 팝오버 오픈 시 바깥 클릭 · Esc · Ctrl+1~9 점프 단축키 처리
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        return;
      }
      const usesJumpMod = isMacPlatform()
        ? event.metaKey && !event.ctrlKey && !event.altKey
        : event.ctrlKey && !event.metaKey && !event.altKey;
      if (usesJumpMod && /^[1-9]$/.test(event.key)) {
        const idx = Number(event.key) - 1;
        const entry = displayEntries[idx];
        if (entry) {
          event.preventDefault();
          setHighlightedIndex(idx);
          selectEntry(entry, entry.kind === "local");
        }
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [displayEntries, open, selectEntry]);

  // 팝오버 열릴 때 정밀 포인터 기기에서만 검색 입력에 자동 포커스
  useEffect(() => {
    if (!open) return;
    if (window.matchMedia("(pointer: fine)").matches) {
      window.requestAnimationFrame(() => {
        searchInputRef.current?.focus({ preventScroll: true });
      });
    }
  }, [open]);

  // 좌측 레일 슬라이딩 인디케이터 위치 계산
  useLayoutEffect(() => {
    if (!open) return;
    const container = railContentRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(
      `[data-rail-id="${CSS.escape(rail)}"]`,
    );
    if (!target) {
      setIndicatorTop(null);
      return;
    }
    setIndicatorTop(target.offsetTop + target.offsetHeight / 2 - 10);
  }, [enabledProviders, open, rail]);

  const handleRailSwitch = (nextRail: RailSelection) => {
    setRail(nextRail);
    setHighlightedIndex(0);
    if (window.matchMedia("(pointer: fine)").matches) {
      window.requestAnimationFrame(() => {
        searchInputRef.current?.focus({ preventScroll: true });
      });
    }
  };

  const scrollRowIntoView = (index: number) => {
    const row = listRef.current?.querySelector<HTMLElement>(`[data-model-row-index="${index}"]`);
    row?.scrollIntoView({ block: "nearest" });
  };

  const handleSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      if (displayEntries.length === 0) return;
      event.preventDefault();
      const next = (safeHighlightedIndex + 1) % displayEntries.length;
      setHighlightedIndex(next);
      scrollRowIntoView(next);
      return;
    }
    if (event.key === "ArrowUp") {
      if (displayEntries.length === 0) return;
      event.preventDefault();
      const next =
        safeHighlightedIndex <= 0 ? displayEntries.length - 1 : safeHighlightedIndex - 1;
      setHighlightedIndex(next);
      scrollRowIntoView(next);
      return;
    }
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      const entry = displayEntries[safeHighlightedIndex];
      if (entry) {
        event.preventDefault();
        selectEntry(entry, entry.kind === "local");
      }
      return;
    }
    if (
      event.key === "ArrowRight" &&
      event.currentTarget.selectionStart === event.currentTarget.value.length &&
      targetLocal &&
      thinkingChoices.length > 0
    ) {
      event.preventDefault();
      focusEffortColumn();
    }
  };

  const handleEffortKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      searchInputRef.current?.focus({ preventScroll: true });
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const buttons = Array.from(
        event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-effort-level]:not(:disabled)"),
      );
      if (buttons.length === 0) return;
      event.preventDefault();
      const currentIdx = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const nextIdx =
        event.key === "ArrowDown"
          ? (currentIdx + 1) % buttons.length
          : currentIdx <= 0
            ? buttons.length - 1
            : currentIdx - 1;
      buttons[nextIdx]?.focus({ preventScroll: true });
    }
  };

  const triggerLabel =
    selection.mode === "local" && selectedLocalProvider
      ? activeModelOption?.name ?? selection.modelId
      : serverModelLabel;

  const triggerThinkingLabel =
    selection.mode === "local" && selectedLocalProvider
      ? THINKING_LABELS[
          selection.thinkingLevel ?? activeModelOption?.defaultThinking ?? "medium"
        ]
      : null;

  const footerStatus = useMemo(() => {
    if (activeRailProvider) {
      return {
        ready: activeRailProvider.status === "ready",
        label:
          activeRailProvider.status === "ready"
            ? `${activeRailProvider.label} · 인증됨`
            : `${activeRailProvider.label} · 연결 필요`,
      };
    }
    if (selection.mode === "local" && selectedLocalProvider) {
      return {
        ready: selectedLocalProvider.status === "ready",
        label:
          selectedLocalProvider.status === "ready"
            ? `${selectedLocalProvider.label} · 인증됨`
            : `${selectedLocalProvider.label} · 연결 필요`,
      };
    }
    return {
      ready: true,
      label: "Fellow 서버 모델",
    };
  }, [activeRailProvider, selectedLocalProvider, selection.mode]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        aria-expanded={open}
        aria-label="모델 및 프로바이더 선택"
        onClick={() => {
          if (!open) {
            const initialRail = selection.mode === "local" ? selection.instanceId : "server";
            setRail(initialRail);
            setSearch("");
            setHighlightedIndex(0);
          }
          setOpen((v) => !v);
        }}
        className={`h-7 px-2 rounded-[7px] text-[12px] font-medium text-normal inline-flex items-center gap-1.5 max-w-[260px] cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
          open
            ? "bg-surface-selected text-normal"
            : "hover:bg-surface-hover active:bg-surface-active"
        }`}
      >
        {selection.mode === "local" && selectedLocalProvider ? (
          <ProviderBrandIcon
            kind={selectedLocalProvider.kind}
            color={selectedLocalProvider.accentColor}
            size={15}
            className="shrink-0"
          />
        ) : (
          <Icon name="server" size={14} className="text-quiet shrink-0" />
        )}
        <span className="truncate">{triggerLabel}</span>
        {triggerThinkingLabel ? (
          <span className="text-[11px] font-normal text-quiet shrink-0">
            {triggerThinkingLabel}
          </span>
        ) : null}
        <Icon name="chevron-down" size={12} className="text-quiet shrink-0" />
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="모델 선택"
          className="fellow-menu-popover absolute bottom-9 right-0 z-40 w-[min(560px,calc(100vw-24px))] rounded-[12px] p-0 overflow-hidden"
        >
          <div className="flex flex-col sm:flex-row sm:h-[324px]">
            {/* 좌측 프로바이더 아이콘 레일 */}
            <div className="flex sm:flex-col items-center sm:w-11 shrink-0 bg-surface-lowered border-b sm:border-b-0 sm:border-r border-surface">
              <div
                ref={railContentRef}
                className="relative flex sm:flex-col items-center gap-1 p-1.5 sm:flex-1 overflow-x-auto sm:overflow-x-hidden sm:overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {indicatorTop !== null ? (
                  <span
                    aria-hidden="true"
                    className="hidden sm:block pointer-events-none absolute right-[3px] w-[3px] h-5 rounded-full bg-brand transition-[top] duration-150 ease-out"
                    style={{ top: indicatorTop }}
                  />
                ) : null}

                <button
                  type="button"
                  data-rail-id="favorites"
                  title="즐겨찾기"
                  aria-label="즐겨찾기"
                  aria-pressed={rail === "favorites"}
                  onClick={() => handleRailSwitch("favorites")}
                  className={`w-8 h-8 rounded-[7px] inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                    rail === "favorites"
                      ? "bg-surface-selected text-normal"
                      : "text-quiet hover:bg-surface-hover hover:text-normal active:bg-surface-active"
                  }`}
                >
                  <Icon name="star" variant={rail === "favorites" ? "duotone" : "linear"} size={16} />
                </button>

                <span className="w-px h-5 sm:w-5 sm:h-px bg-[var(--hkui-sys-color-surface-border)] my-0 sm:my-0.5 shrink-0" aria-hidden="true" />

                <button
                  type="button"
                  data-rail-id="server"
                  title="Fellow 서버 모델"
                  aria-label="Fellow 서버 모델"
                  aria-pressed={rail === "server"}
                  onClick={() => handleRailSwitch("server")}
                  className={`w-8 h-8 rounded-[7px] inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                    rail === "server"
                      ? "bg-surface-selected text-normal"
                      : "text-quiet hover:bg-surface-hover hover:text-normal active:bg-surface-active"
                  }`}
                >
                  <Icon name="server" variant={rail === "server" ? "duotone" : "linear"} size={16} />
                </button>

                {enabledProviders.map((prov) => {
                  const active = rail === prov.instanceId;
                  const ready = prov.status === "ready";
                  return (
                    <button
                      key={prov.instanceId}
                      type="button"
                      data-rail-id={prov.instanceId}
                      title={`${prov.label} (${ready ? "인증됨" : "연결 필요"})`}
                      aria-label={prov.label}
                      aria-pressed={active}
                      onClick={() => handleRailSwitch(prov.instanceId)}
                      className={`relative w-8 h-8 rounded-[7px] inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                        active
                          ? "bg-surface-selected text-normal"
                          : "text-quiet hover:bg-surface-hover hover:text-normal active:bg-surface-active"
                      } ${ready ? "" : "opacity-55"}`}
                    >
                      <ProviderBrandIcon
                        kind={prov.kind}
                        color={prov.kind === "codex" ? undefined : prov.accentColor}
                        size={19}
                      />
                      {!ready ? (
                        <span
                          aria-hidden="true"
                          className={`absolute bottom-0.5 right-0.5 w-2 h-2 rounded-full border border-surface-lowered ${
                            prov.status === "outdated"
                              ? "bg-[var(--hkui-sys-color-warning-fill-loud)]"
                              : "bg-[var(--hkui-sys-color-danger-fill-loud)]"
                          }`}
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>

              <div className="shrink-0 p-1.5 sm:pt-0 ml-auto sm:ml-0">
                <Link
                  to="/account/local-providers"
                  title="로컬 프로바이더 관리"
                  aria-label="로컬 프로바이더 관리"
                  onClick={() => setOpen(false)}
                  className="w-8 h-8 rounded-[7px] inline-flex items-center justify-center text-quiet hover:bg-surface-hover hover:text-normal active:bg-surface-active cursor-pointer transition-colors"
                >
                  <Icon name="plus" size={16} />
                </Link>
              </div>
            </div>

            {/* 중앙 검색 + 1줄 콤팩트 모델 목록 */}
            <div className="flex flex-col flex-1 min-w-0 min-h-[200px] sm:min-h-0">
              <div className="h-10 px-3 border-b border-surface flex items-center gap-2 shrink-0">
                <Icon name="search" size={14} className="text-quiet shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setHighlightedIndex(0);
                  }}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="모델 검색..."
                  aria-label="모델 검색"
                  className="w-full bg-transparent text-[13px] text-normal placeholder:text-quiet focus:outline-none"
                />
                {search ? (
                  <button
                    type="button"
                    aria-label="검색어 지우기"
                    onClick={() => {
                      setSearch("");
                      setHighlightedIndex(0);
                      searchInputRef.current?.focus({ preventScroll: true });
                    }}
                    className="w-5 h-5 rounded-[5px] inline-flex items-center justify-center text-quiet hover:bg-surface-hover hover:text-normal cursor-pointer shrink-0 transition-colors"
                  >
                    <Icon name="close" size={12} />
                  </button>
                ) : null}
              </div>

              <div
                ref={listRef}
                role="listbox"
                aria-label="모델 목록"
                className="flex-1 overflow-y-auto overscroll-contain p-1.5 flex flex-col gap-0.5"
              >
                {!isSearching && activeRailProvider && activeRailProvider.status !== "ready" ? (
                  <div className="p-3 flex flex-col gap-2">
                    <span className="text-[12.5px] font-semibold text-danger">
                      {activeRailProvider.label} 연결 필요
                    </span>
                    <p className="text-[12px] text-quiet m-0 leading-relaxed">
                      {activeRailProvider.statusMessage ?? "인증 또는 설치 상태를 확인해 주세요."}
                    </p>
                    <Button
                      variant="outlined"
                      size="s"
                      className="self-start mt-0.5"
                      render={
                        <Link
                          to="/account/local-providers"
                          onClick={() => setOpen(false)}
                        />
                      }
                    >
                      설정 열기 →
                    </Button>
                  </div>
                ) : displayEntries.length === 0 ? (
                  <p className="text-[12.5px] text-quiet px-3 py-6 text-center m-0">
                    {isSearching
                      ? "일치하는 모델이 없어요."
                      : rail === "favorites"
                        ? "즐겨찾기한 로컬 모델이 없어요."
                        : "표시할 모델이 없어요."}
                  </p>
                ) : (
                  displayEntries.map((entry, idx) => {
                    const isHighlighted = idx === safeHighlightedIndex;
                    const isSelected =
                      entry.kind === "server"
                        ? selection.mode === "server"
                        : selection.mode === "local" &&
                          selection.instanceId === entry.provider.instanceId &&
                          selection.modelId === entry.model.id;
                    const jumpLabel = idx < 9 ? `${modPrefix}${idx + 1}` : null;

                    if (entry.kind === "server") {
                      return (
                        <div
                          key={entry.key}
                          role="option"
                          aria-selected={isSelected}
                          data-model-row-index={idx}
                          onMouseEnter={() => setHighlightedIndex(idx)}
                          onClick={() => selectEntry(entry, false)}
                          className={`group h-8 px-2 rounded-[7px] flex items-center gap-2 cursor-pointer transition-colors shrink-0 ${
                            isHighlighted
                              ? "bg-surface-hover"
                              : "active:bg-surface-active"
                          }`}
                        >
                          <Icon name="server" size={15} className="text-quiet shrink-0" />
                          <span className="min-w-0 flex-1 flex items-center gap-1.5">
                            <span className="text-[13px] font-medium text-normal truncate">
                              {entry.label}
                            </span>
                            {isSelected ? (
                              <Icon name="check" size={13} className="text-normal shrink-0" />
                            ) : null}
                          </span>
                          {jumpLabel ? (
                            <kbd className="text-[10px] font-medium text-quiet bg-surface-lowered border border-surface rounded-[4px] px-1.5 py-[1px] shrink-0">
                              {jumpLabel}
                            </kbd>
                          ) : null}
                        </div>
                      );
                    }

                    const { provider, model } = entry;
                    return (
                      <div
                        key={entry.key}
                        role="option"
                        aria-selected={isSelected}
                        data-model-row-index={idx}
                        title={model.id}
                        onMouseEnter={() => setHighlightedIndex(idx)}
                        onClick={() => selectEntry(entry, true)}
                        className={`group h-8 px-2 rounded-[7px] flex items-center gap-2 cursor-pointer transition-colors shrink-0 ${
                          isHighlighted
                            ? "bg-surface-hover"
                            : "active:bg-surface-active"
                        }`}
                      >
                        <ProviderBrandIcon
                          kind={provider.kind}
                          color={provider.kind === "codex" ? undefined : provider.accentColor}
                          size={16}
                          className="shrink-0"
                        />
                        <span className="min-w-0 flex-1 flex items-center gap-1.5">
                          <span className="text-[13px] font-medium text-normal truncate">
                            {model.name}
                          </span>
                          {isSelected ? (
                            <Icon name="check" size={13} className="text-normal shrink-0" />
                          ) : null}
                        </span>
                        <button
                          type="button"
                          aria-label={model.favorite ? `${model.name} 즐겨찾기 해제` : `${model.name} 즐겨찾기`}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFavorite(provider, model.id);
                          }}
                          className={`w-6 h-6 rounded-[5px] inline-flex items-center justify-center shrink-0 cursor-pointer transition-all hover:bg-surface-hover active:bg-surface-active ${
                            model.favorite
                              ? "text-warning-on-quiet opacity-100"
                              : isHighlighted
                                ? "text-quiet opacity-100"
                                : "text-quiet opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(pointer:coarse)]:opacity-100"
                          }`}
                        >
                          <Icon
                            name="star"
                            variant={model.favorite ? "duotone" : "linear"}
                            size={13}
                          />
                        </button>
                        {jumpLabel ? (
                          <kbd className="text-[10px] font-medium text-quiet bg-surface-lowered border border-surface rounded-[4px] px-1.5 py-[1px] shrink-0">
                            {jumpLabel}
                          </kbd>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* 우측 추론 강도 열 (도킹 프리뷰 & 원클릭 선택) */}
            <div
              ref={effortColRef}
              onKeyDown={handleEffortKeyDown}
              className="flex flex-col sm:w-[172px] shrink-0 border-t sm:border-t-0 sm:border-l border-surface bg-surface-lowered/55"
            >
              <div className="h-10 px-3 border-b border-surface flex items-center justify-between gap-2 shrink-0">
                <span className="text-[12px] font-medium text-quiet shrink-0">추론 강도</span>
                {targetLocal ? (
                  <span className="text-[11px] text-quiet truncate">
                    {getShortModelLabel(targetLocal.model.name)}
                  </span>
                ) : null}
              </div>

              <div
                role="radiogroup"
                aria-label="추론 강도"
                className="flex-1 overflow-y-auto overscroll-contain p-1.5 flex flex-row sm:flex-col gap-0.5 flex-wrap sm:flex-nowrap"
              >
                {targetLocal && thinkingChoices.length > 0 ? (
                  thinkingChoices.map((level) => {
                    const active = currentTargetThinking === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-effort-level={level}
                        onClick={() => {
                          onSelect({
                            mode: "local",
                            instanceId: targetLocal.provider.instanceId,
                            modelId: targetLocal.model.id,
                            thinkingLevel: level,
                          });
                        }}
                        className={`h-8 px-2 rounded-[7px] text-left text-[12.5px] inline-flex sm:flex items-center justify-between gap-2 cursor-pointer transition-colors shrink-0 ${
                          active
                            ? "bg-surface-selected text-normal font-medium"
                            : "text-quiet hover:bg-surface-hover hover:text-normal active:bg-surface-active"
                        }`}
                      >
                        <span>{THINKING_LABELS[level]}</span>
                        {active ? (
                          <Icon name="check" size={13} className="text-normal shrink-0" />
                        ) : null}
                      </button>
                    );
                  })
                ) : (
                  <p className="text-[11.5px] text-quiet px-2 py-2 m-0 leading-relaxed">
                    로컬 모델을 고르면 추론 강도를 조절할 수 있어요.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* 하단 상태 푸터 */}
          <div className="border-t border-surface bg-surface-lowered/70 px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-quiet min-w-0 truncate">
              <span
                aria-hidden="true"
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  footerStatus.ready
                    ? "bg-[var(--hkui-sys-color-success-fill-loud)]"
                    : "bg-[var(--hkui-sys-color-danger-fill-loud)]"
                }`}
              />
              <span className="truncate">{footerStatus.label}</span>
            </span>
            <Link
              to="/account/local-providers"
              onClick={() => setOpen(false)}
              className="px-1.5 py-0.5 -mr-1.5 rounded-[5px] text-quiet hover:text-normal hover:bg-surface-hover active:bg-surface-active cursor-pointer transition-colors shrink-0"
            >
              프로바이더 관리
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
