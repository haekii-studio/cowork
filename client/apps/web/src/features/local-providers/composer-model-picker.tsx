import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import type {
  LocalProviderModelOption,
  LocalProviderSummary,
  LocalProviderThinkingLevel,
} from "@coop/desktop-contract";
import { Icon } from "@/shared/ui/icon";
import {
  type ComposerModelSelection,
  upsertLocalProviderSummary,
  useLocalProviders,
} from "./local-provider-store";
import { getDesktopBridge } from "@/shared/platform/runtime";

const THINKING_LABELS: Record<LocalProviderThinkingLevel, string> = {
  off: "꺼짐",
  low: "낮음",
  medium: "보통",
  high: "높음",
  xhigh: "매우 높음",
};

const KIND_MONOGRAM: Record<LocalProviderSummary["kind"], string> = {
  claude: "C",
  codex: "O",
  antigravity: "A",
};

type RailSelection = "favorites" | "server" | string;

interface ComposerModelPickerProps {
  serverModelLabel: string;
  selection: ComposerModelSelection;
  disabled?: boolean;
  onSelect: (selection: ComposerModelSelection) => void;
}

/**
 * T3 Code 스타일 통합 모델·프로바이더 선택기 (좌측 프로바이더 아이콘 레일 · 검색 가능 모델 목록 · 우측 추론 강도).
 * Haekii UI v2 시맨틱 토큰과 Solar 아이콘만 사용합니다.
 */
export function ComposerModelPicker({
  serverModelLabel,
  selection,
  disabled = false,
  onSelect,
}: ComposerModelPickerProps) {
  const providers = useLocalProviders();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [rail, setRail] = useState<RailSelection>(
    selection.mode === "local" ? selection.instanceId : "server",
  );
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const enabledProviders = useMemo(
    () => providers.filter((p) => p.enabled),
    [providers],
  );

  const selectedLocalProvider =
    selection.mode === "local"
      ? enabledProviders.find((p) => p.instanceId === selection.instanceId) ?? null
      : null;

  const activeProvider =
    rail !== "favorites" && rail !== "server"
      ? enabledProviders.find((p) => p.instanceId === rail) ?? null
      : null;

  const favoriteItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list: Array<{ provider: LocalProviderSummary; model: LocalProviderModelOption }> = [];
    for (const provider of enabledProviders) {
      for (const model of provider.models) {
        if (!model.favorite || model.hidden) continue;
        if (q && !model.name.toLowerCase().includes(q) && !model.id.toLowerCase().includes(q)) {
          continue;
        }
        list.push({ provider, model });
      }
    }
    return list;
  }, [enabledProviders, search]);

  const filteredModels = useMemo(() => {
    if (!activeProvider) return [];
    const q = search.trim().toLowerCase();
    return activeProvider.models.filter((m) => {
      if (m.hidden) return false;
      if (!q) return true;
      return m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q);
    });
  }, [activeProvider, search]);

  const activeModelOption = useMemo(() => {
    if (selection.mode !== "local" || !selectedLocalProvider) return null;
    return selectedLocalProvider.models.find((m) => m.id === selection.modelId) ?? null;
  }, [selection, selectedLocalProvider]);

  const thinkingChoices: LocalProviderThinkingLevel[] =
    activeModelOption?.thinkingLevels.length
      ? activeModelOption.thinkingLevels
      : selectedLocalProvider
        ? ["low", "medium", "high"]
        : [];

  const toggleFavorite = (provider: LocalProviderSummary, modelId: string) => {
    const bridge = getDesktopBridge();
    if (!bridge?.providers.update) return;
    const next = provider.favoriteModelIds.includes(modelId)
      ? provider.favoriteModelIds.filter((id) => id !== modelId)
      : [...provider.favoriteModelIds, modelId];
    void bridge.providers
      .update({ instanceId: provider.instanceId, favoriteModelIds: next })
      .then((updated) => upsertLocalProviderSummary(updated));
  };

  const triggerLabel =
    selection.mode === "local" && selectedLocalProvider
      ? `${selectedLocalProvider.label} · ${selection.modelId}`
      : serverModelLabel;

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        aria-expanded={open}
        aria-label="모델 및 프로바이더 선택"
        onClick={() => {
          setRail(selection.mode === "local" ? selection.instanceId : "server");
          setOpen((v) => !v);
        }}
        className="h-7 px-2.5 rounded-[7px] hover:bg-neutral-quiet text-[11.5px] font-medium text-normal inline-flex items-center gap-1.5 max-w-[230px] disabled:opacity-50"
      >
        <span
          className="w-2 h-2 rounded-full shrink-0"
          style={{
            backgroundColor:
              selection.mode === "local"
                ? (selectedLocalProvider?.accentColor ?? "var(--hkui-sys-color-text-quiet)")
                : "var(--hkui-sys-color-brand-fill-loud)",
          }}
        />
        <span className="truncate">{triggerLabel}</span>
        <Icon name="chevron-down" size={12} className="text-quiet shrink-0" />
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="모델 선택"
          className="absolute bottom-9 right-0 z-40 w-[min(520px,calc(100vw-32px))] rounded-[12px] bg-surface border border-surface shadow-lg overflow-hidden"
        >
          <div className="grid grid-cols-[44px_minmax(0,1fr)_118px] min-h-[260px] max-h-[340px]">
            {/* 좌측 프로바이더 아이콘 레일 */}
            <div className="flex flex-col items-center gap-1 py-2 px-1.5 bg-surface-lowered border-r border-surface">
              <button
                type="button"
                title="즐겨찾기"
                onClick={() => setRail("favorites")}
                className={`w-8 h-8 rounded-[8px] inline-flex items-center justify-center ${
                  rail === "favorites"
                    ? "bg-surface text-warning-on-quiet border border-surface"
                    : "text-quiet hover:text-normal"
                }`}
              >
                <Icon name="star" variant={rail === "favorites" ? "duotone" : "linear"} size={15} />
              </button>

              <button
                type="button"
                title="Co-op 서버 모델"
                onClick={() => setRail("server")}
                className={`w-8 h-8 rounded-[8px] inline-flex items-center justify-center ${
                  rail === "server"
                    ? "bg-surface text-normal border border-surface"
                    : "text-quiet hover:text-normal"
                }`}
              >
                <Icon name="server" variant={rail === "server" ? "duotone" : "linear"} size={15} />
              </button>

              <span className="w-5 h-px bg-surface my-0.5" aria-hidden="true" />

              {enabledProviders.map((prov) => {
                const active = rail === prov.instanceId;
                return (
                  <button
                    key={prov.instanceId}
                    type="button"
                    title={`${prov.label} (${prov.status === "ready" ? "인증됨" : prov.status})`}
                    onClick={() => setRail(prov.instanceId)}
                    className={`relative w-8 h-8 rounded-[8px] inline-flex items-center justify-center text-[12px] font-bold ${
                      active
                        ? "bg-surface text-normal border border-brand"
                        : "text-quiet hover:bg-surface hover:text-normal"
                    }`}
                  >
                    <span style={{ color: prov.accentColor ?? undefined }}>
                      {KIND_MONOGRAM[prov.kind]}
                    </span>
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full border border-surface ${
                        prov.status === "ready"
                          ? "bg-[var(--hkui-sys-color-success-fill-loud)]"
                          : "bg-[var(--hkui-sys-color-danger-fill-loud)]"
                      }`}
                    />
                  </button>
                );
              })}

              <Link
                to="/account/local-providers"
                title="로컬 프로바이더 관리"
                onClick={() => setOpen(false)}
                className="mt-auto w-8 h-8 rounded-[8px] inline-flex items-center justify-center text-quiet hover:text-normal hover:bg-surface"
              >
                <Icon name="plus" size={15} />
              </Link>
            </div>

            {/* 중앙 검색 가능 모델 목록 */}
            <div className="flex flex-col min-w-0 border-r border-surface">
              <div className="px-2.5 py-2 border-b border-surface flex items-center gap-1.5">
                <Icon name="search" size={13} className="text-quiet shrink-0" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="모델 검색..."
                  aria-label="모델 검색"
                  className="w-full bg-transparent text-[12.5px] text-normal placeholder:text-quiet focus:outline-none"
                />
              </div>

              <div className="flex-1 overflow-y-auto p-1.5 flex flex-col gap-0.5">
                {rail === "server" ? (
                  <button
                    type="button"
                    onClick={() => {
                      onSelect({ mode: "server" });
                      setOpen(false);
                    }}
                    className={`w-full px-2.5 py-2 rounded-[7px] text-left flex items-center justify-between gap-2 text-[12.5px] ${
                      selection.mode === "server"
                        ? "bg-surface-raised text-normal font-medium"
                        : "text-normal hover:bg-surface-lowered"
                    }`}
                  >
                    <span className="truncate">{serverModelLabel}</span>
                    {selection.mode === "server" ? <Icon name="check" size={13} /> : null}
                  </button>
                ) : rail === "favorites" ? (
                  favoriteItems.length === 0 ? (
                    <p className="text-[12px] text-quiet p-3 m-0">
                      즐겨찾기한 로컬 모델이 없어요.
                    </p>
                  ) : (
                    favoriteItems.map(({ provider, model }) => {
                      const selected =
                        selection.mode === "local" &&
                        selection.instanceId === provider.instanceId &&
                        selection.modelId === model.id;
                      return (
                        <button
                          key={`${provider.instanceId}:${model.id}`}
                          type="button"
                          onClick={() => {
                            onSelect({
                              mode: "local",
                              instanceId: provider.instanceId,
                              modelId: model.id,
                              thinkingLevel: model.defaultThinking ?? "medium",
                            });
                            setOpen(false);
                          }}
                          className={`w-full px-2.5 py-2 rounded-[7px] text-left flex items-center justify-between gap-2 text-[12.5px] ${
                            selected ? "bg-surface-raised font-medium" : "hover:bg-surface-lowered"
                          }`}
                        >
                          <span className="flex flex-col min-w-0">
                            <span className="text-normal truncate">{model.name}</span>
                            <span className="text-[11px] text-quiet truncate">{provider.label}</span>
                          </span>
                          {selected ? <Icon name="check" size={13} /> : null}
                        </button>
                      );
                    })
                  )
                ) : activeProvider ? (
                  activeProvider.status !== "ready" ? (
                    <div className="p-3 flex flex-col gap-2">
                      <span className="text-[12.5px] font-medium text-danger">
                        {activeProvider.label} 연결 필요
                      </span>
                      <p className="text-[11.5px] text-quiet m-0">
                        {activeProvider.statusMessage ?? "인증 또는 설치 상태를 확인해 주세요."}
                      </p>
                      <Link
                        to="/account/local-providers"
                        onClick={() => setOpen(false)}
                        className="coop-btn-secondary h-7 px-2.5 self-start text-[11.5px]"
                      >
                        설정 열기 →
                      </Link>
                    </div>
                  ) : filteredModels.length === 0 ? (
                    <p className="text-[12px] text-quiet p-3 m-0">일치하는 모델이 없어요.</p>
                  ) : (
                    filteredModels.map((model) => {
                      const selected =
                        selection.mode === "local" &&
                        selection.instanceId === activeProvider.instanceId &&
                        selection.modelId === model.id;
                      return (
                        <div
                          key={model.id}
                          className={`group flex items-center gap-1 rounded-[7px] pr-1 ${
                            selected ? "bg-surface-raised" : "hover:bg-surface-lowered"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelect({
                                mode: "local",
                                instanceId: activeProvider.instanceId,
                                modelId: model.id,
                                thinkingLevel: model.defaultThinking ?? "medium",
                              });
                              setOpen(false);
                            }}
                            className="flex-1 min-w-0 px-2.5 py-1.5 text-left flex flex-col"
                          >
                            <span className="text-[12.5px] font-medium text-normal truncate">
                              {model.name}
                            </span>
                            <span className="text-[10.5px] font-mono text-quiet truncate">
                              {model.id}
                            </span>
                          </button>
                          <button
                            type="button"
                            aria-label={`${model.name} 즐겨찾기`}
                            onClick={() => toggleFavorite(activeProvider, model.id)}
                            className={`w-6 h-6 rounded-[5px] inline-flex items-center justify-center shrink-0 ${
                              model.favorite
                                ? "text-warning-on-quiet"
                                : "text-quiet opacity-0 group-hover:opacity-100"
                            }`}
                          >
                            <Icon
                              name="star"
                              variant={model.favorite ? "duotone" : "linear"}
                              size={12}
                            />
                          </button>
                          {selected ? (
                            <Icon name="check" size={12} className="text-normal shrink-0 mr-1" />
                          ) : null}
                        </div>
                      );
                    })
                  )
                ) : null}
              </div>
            </div>

            {/* 우측 추론 강도 패널 */}
            <div className="flex flex-col p-2 gap-1 bg-surface-lowered/60">
              <span className="text-[11px] font-semibold text-quiet px-1.5 pb-0.5">추론 강도</span>
              {selection.mode === "local" && thinkingChoices.length > 0 ? (
                thinkingChoices.map((level) => {
                  const active = (selection.thinkingLevel ?? activeModelOption?.defaultThinking) === level;
                  return (
                    <button
                      key={level}
                      type="button"
                      onClick={() =>
                        onSelect({
                          ...selection,
                          thinkingLevel: level,
                        })
                      }
                      className={`h-7 px-2 rounded-[6px] text-left text-[12px] flex items-center justify-between ${
                        active
                          ? "bg-surface text-normal font-medium border border-surface"
                          : "text-quiet hover:text-normal hover:bg-surface/60"
                      }`}
                    >
                      <span>{THINKING_LABELS[level]}</span>
                      {active ? <Icon name="check" size={11} /> : null}
                    </button>
                  );
                })
              ) : (
                <p className="text-[11px] text-quiet px-1.5 m-0">
                  로컬 모델을 고르면 추론 강도를 조절할 수 있어요.
                </p>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
