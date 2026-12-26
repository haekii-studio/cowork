import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, ChatComposer, useToast } from "@haekii-studio/ui-react";
import { Icon } from "@/shared/ui/icon";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { AssistantProfileView, LlmProviderType } from "@/shared/api/types";

interface SlashCommandItem {
  id: string;
  command: string;
  description: string;
  sourceLabel: string;
  kind: "command" | "skill";
  action: "new-thread" | "toggle-context" | "insert";
  insertText?: string;
}

interface AssistantComposerBarProps {
  profile: AssistantProfileView | undefined;
  isAdmin: boolean;
  value: string;
  streaming: boolean;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  onStop: () => void;
  onNewThread: () => void;
  onToggleContext: () => void;
}

const PROVIDER_MONOGRAM: Record<LlmProviderType, string> = {
  google: "G",
  openai: "O",
  anthropic: "A",
  openai_compatible: "C",
};

const MODEL_PRESETS: Record<LlmProviderType, readonly string[]> = {
  google: [
    "gemini-3.5-flash",
    "gemini-3.5-flash-lite",
    "gemini-3.1-pro-preview",
    "gemini-2.5-pro",
  ],
  openai: ["gpt-4.1-mini", "gpt-4.1", "o4-mini"],
  anthropic: ["claude-sonnet-4-5", "claude-opus-4-5", "claude-haiku-4-5"],
  openai_compatible: ["llama3.3", "qwen2.5-coder:32b"],
};

export function AssistantComposerBar({
  profile,
  isAdmin,
  value,
  streaming,
  onChange,
  onSubmit,
  onStop,
  onNewThread,
  onToggleContext,
}: AssistantComposerBarProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const wrapRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [modelPopoverOpen, setModelPopoverOpen] = useState(false);
  const [commandMenuPinned, setCommandMenuPinned] = useState(false);
  const [selectedProviderId, setSelectedProviderId] = useState<string>("");
  const [customModel, setCustomModel] = useState("");
  const [slashIndex, setSlashIndex] = useState(0);

  const updateModelMutation = useMutation({
    mutationFn: (payload: {
      preferredProviderId: string | null;
      preferredModel: string | null;
    }) => {
      if (!profile) return Promise.reject(new Error("비서 프로필이 준비되지 않았습니다."));
      return coworkApi.assistant.updateBot(profile.id, {
        preferredProviderId: payload.preferredProviderId,
        preferredModel: payload.preferredModel,
      });
    },
    onSuccess: (nextProfile) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBots }),
        queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantProfile }),
      ]);
      setModelPopoverOpen(false);
      setCustomModel("");
      toast.show({
        title: `모델을 ${nextProfile.activeLlm.model ?? "기본값"}으로 전환했습니다.`,
        color: "success",
      });
    },
    onError: (err) => {
      toast.show({
        title: "모델 변경 실패",
        description: err instanceof ProblemDetailsError ? err.message : undefined,
        color: "danger",
      });
    },
  });

  useEffect(() => {
    if (!modelPopoverOpen && !commandMenuPinned) return;
    const openedAt = performance.now();
    const onPointerDown = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setModelPopoverOpen(false);
        setCommandMenuPinned(false);
      }
    };
    const onScroll = (event: Event) => {
      if (performance.now() - openedAt < 120) return;
      const target = event.target;
      if (target instanceof Node && wrapRef.current?.contains(target)) return;
      setModelPopoverOpen(false);
      setCommandMenuPinned(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setModelPopoverOpen(false);
        setCommandMenuPinned(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("keydown", onKey);
    };
  }, [modelPopoverOpen, commandMenuPinned]);

  const equipments = profile?.equipments;
  const slashCommands = useMemo<SlashCommandItem[]>(() => {
    const base: SlashCommandItem[] = [
      {
        id: "ontology",
        command: "/지식",
        description: "회사 제품·정책·용어를 찾아 요약해 달라고 요청합니다",
        sourceLabel: "회사 지식",
        kind: "command",
        action: "insert",
        insertText: "회사 지식에서 다음 주제를 찾아 요약해 줘: ",
      },
      {
        id: "catalog",
        command: "/도구",
        description: "익스텐션에서 바로 쓸 수 있는 앱과 스킬을 찾습니다",
        sourceLabel: "익스텐션",
        kind: "command",
        action: "insert",
        insertText: "익스텐션에서 활용할 수 있는 앱과 스킬 목록을 정리해 줘.",
      },
      {
        id: "memory",
        command: "/기억",
        description: "내 기억에 저장된 항목을 보거나 새 선호를 기록합니다",
        sourceLabel: "내 기억",
        kind: "command",
        action: "insert",
        insertText: "내 기억에 저장된 항목을 보여 주고 다음 기준을 추가해 줘: ",
      },
      {
        id: "new-thread",
        command: "/새대화",
        description: "현재 대화를 두고 새 1:1 대화를 시작합니다",
        sourceLabel: "대화",
        kind: "command",
        action: "new-thread",
      },
      {
        id: "inspector",
        command: "/설정",
        description: "도구·내 기억·비서 설정 패널을 엽니다",
        sourceLabel: "비서 정보",
        kind: "command",
        action: "toggle-context",
      },
    ];

    const skills: SlashCommandItem[] = (equipments ?? [])
      .filter((item) => item.itemType === "skill")
      .map((item) => ({
        id: `skill-${item.id}`,
        command: `/스킬:${item.slug}`,
        description: item.title,
        sourceLabel: "내 스킬",
        kind: "skill",
        action: "insert",
        insertText: `[${item.title}] 스킬을 적용해 다음 작업을 도와 줘: `,
      }));

    return [...base, ...skills];
  }, [equipments]);

  const executeSlashCommand = (item: SlashCommandItem) => {
    setCommandMenuPinned(false);
    if (item.action === "new-thread") {
      onChange("");
      onNewThread();
      return;
    }
    if (item.action === "toggle-context") {
      onChange("");
      onToggleContext();
      return;
    }
    onChange(item.insertText ?? "");
    textareaRef.current?.focus();
  };

  const slashQuery = value.startsWith("/") ? value.slice(1).trim().toLowerCase() : null;
  const visibleSlashCommands =
    slashQuery !== null
      ? slashCommands.filter(
          (item) =>
            !slashQuery ||
            item.command.toLowerCase().includes(slashQuery) ||
            item.description.toLowerCase().includes(slashQuery),
        )
      : commandMenuPinned
        ? slashCommands
        : [];

  const slashMenuOpen =
    (slashQuery !== null || commandMenuPinned) && visibleSlashCommands.length > 0 && !streaming;
  const activeSlashIndex =
    visibleSlashCommands.length > 0 ? slashIndex % visibleSlashCommands.length : 0;

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!slashMenuOpen) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSlashIndex((prev) => (prev + 1) % visibleSlashCommands.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSlashIndex(
        (prev) => (prev - 1 + visibleSlashCommands.length) % visibleSlashCommands.length,
      );
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      const picked = visibleSlashCommands[activeSlashIndex];
      if (picked) executeSlashCommand(picked);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setCommandMenuPinned(false);
      if (value.startsWith("/")) onChange("");
    }
  };

  const providers = profile?.availableProviders ?? [];
  const activeLlm = profile?.activeLlm;
  const currentRailProviderId =
    selectedProviderId || profile?.preferredProviderId || providers[0]?.id || "";
  const activeRailProvider =
    providers.find((p) => p.id === currentRailProviderId) ?? providers[0] ?? null;

  const candidateModels: string[] = (() => {
    if (!activeRailProvider) return [];
    const presets = MODEL_PRESETS[activeRailProvider.providerType] ?? [];
    const seen = new Set<string>([activeRailProvider.defaultModel, ...presets]);
    if (profile?.preferredModel) seen.add(profile.preferredModel);
    return Array.from(seen);
  })();

  const equippedCount = profile?.equipments.length ?? 0;

  return (
    <div ref={wrapRef} className="cowork-composer-host">
      <ChatComposer
        value={value}
        streaming={streaming}
        placeholder="무엇이든 물어보세요…"
        label="개인 비서에게 메시지 입력"
        submitLabel="전송"
        stopLabel="응답 중지"
        textareaRef={textareaRef}
        onValueChange={(next) => {
          setSlashIndex(0);
          if (next.length > 0 && !next.startsWith("/")) {
            setCommandMenuPinned(false);
          }
          onChange(next);
        }}
        onSubmit={onSubmit}
        onStop={onStop}
        onKeyDown={handleKeyDown}
        popup={
          slashMenuOpen ? (
            <div className="cowork-slash-menu" role="listbox" aria-label="빠른 명령 및 내 스킬">
              <div className="cowork-slash-menu-head">
                <span>빠른 명령 · 스킬</span>
                <span className="cowork-mono">/</span>
              </div>
              {visibleSlashCommands.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={idx === activeSlashIndex}
                  className="cowork-slash-item"
                  data-active={idx === activeSlashIndex ? "" : undefined}
                  onMouseEnter={() => setSlashIndex(idx)}
                  onClick={() => executeSlashCommand(item)}
                >
                  <span className="cowork-slash-item-main">
                    <span className="cowork-slash-cmd cowork-mono">{item.command}</span>
                    <span className="cowork-slash-desc">{item.description}</span>
                  </span>
                  <span className="cowork-slash-source">
                    <Icon name={item.kind === "skill" ? "sparkles" : "layers"} size={11} />
                    {item.sourceLabel}
                  </span>
                </button>
              ))}
            </div>
          ) : modelPopoverOpen ? (
            <div className="cowork-model-popover" role="dialog" aria-label="AI 모델 선택">
              {providers.length > 0 ? (
                <div className="cowork-model-popover-grid">
                  <div className="cowork-model-rail" aria-label="AI 서비스">
                    {providers.map((prov) => {
                      const active = prov.id === activeRailProvider?.id;
                      return (
                        <button
                          key={prov.id}
                          type="button"
                          className="cowork-model-rail-btn"
                          data-active={active ? "" : undefined}
                          title={`${prov.name} (${prov.providerType})`}
                          onClick={() => setSelectedProviderId(prov.id)}
                        >
                          <span className="cowork-provider-monogram">
                            {PROVIDER_MONOGRAM[prov.providerType]}
                          </span>
                        </button>
                      );
                    })}
                    {isAdmin ? (
                      <Link
                        to="/admin/llm"
                        className="cowork-model-rail-btn cowork-model-rail-add"
                        title="AI 모델 설정"
                        onClick={() => setModelPopoverOpen(false)}
                      >
                        <Icon name="plus" size={14} />
                      </Link>
                    ) : null}
                  </div>

                  <div className="cowork-model-col">
                    <div className="cowork-model-col-head">
                      <span>{activeRailProvider?.name ?? "AI 서비스"}</span>
                    </div>
                    <div className="cowork-model-list">
                      {candidateModels.map((model) => {
                        const isSelected =
                          activeLlm?.model === model &&
                          (!activeRailProvider ||
                            activeLlm?.providerType === activeRailProvider.providerType);
                        return (
                          <button
                            key={model}
                            type="button"
                            className="cowork-model-row"
                            data-selected={isSelected ? "" : undefined}
                            disabled={updateModelMutation.isPending || profile?.canEdit === false}
                            onClick={() => {
                              if (!activeRailProvider) return;
                              updateModelMutation.mutate({
                                preferredProviderId: activeRailProvider.id,
                                preferredModel:
                                  model === activeRailProvider.defaultModel ? null : model,
                              });
                            }}
                          >
                            <span className="cowork-mono">{model}</span>
                            {isSelected ? <Icon name="check" size={13} /> : null}
                          </button>
                        );
                      })}
                    </div>

                    <form
                      className="cowork-model-custom-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = customModel.trim();
                        if (!trimmed || !activeRailProvider) return;
                        updateModelMutation.mutate({
                          preferredProviderId: activeRailProvider.id,
                          preferredModel: trimmed,
                        });
                      }}
                    >
                      <input
                        type="text"
                        className="cowork-model-custom-input"
                        placeholder="직접 모델 ID 입력..."
                        aria-label="직접 모델 ID 입력"
                        value={customModel}
                        onChange={(e) => setCustomModel(e.target.value)}
                      />
                      <Button
                        type="submit"
                        size="xs"
                        variant="outlined"
                        disabled={!customModel.trim() || updateModelMutation.isPending}
                      >
                        적용
                      </Button>
                    </form>
                  </div>
                </div>
              ) : (
                <div className="cowork-model-empty">
                  <p className="cowork-muted" style={{ margin: 0 }}>
                    등록된 AI 모델이 없습니다.
                  </p>
                  {isAdmin ? (
                    <Link
                      to="/admin/llm"
                      className="cowork-bottom-link"
                      onClick={() => setModelPopoverOpen(false)}
                    >
                      AI 모델 설정 열기 →
                    </Link>
                  ) : null}
                </div>
              )}

              <div className="cowork-model-popover-foot">
                <span className="cowork-composer-perm-caption">
                  <Icon name="shield" size={11} />
                  <span>조회 자동 · 변경 시 확인 요청</span>
                </span>
                {profile?.preferredProviderId || profile?.preferredModel ? (
                  <button
                    type="button"
                    className="cowork-ghost-link"
                    disabled={updateModelMutation.isPending}
                    onClick={() =>
                      updateModelMutation.mutate({
                        preferredProviderId: null,
                        preferredModel: null,
                      })
                    }
                  >
                    기본값 복원
                  </button>
                ) : null}
              </div>
            </div>
          ) : undefined
        }
        start={
          <>
            <button
              type="button"
              className="cowork-composer-icon-btn"
              data-open={slashMenuOpen ? "" : undefined}
              aria-label="빠른 명령 및 스킬 열기"
              aria-expanded={slashMenuOpen}
              title="빠른 명령 · 스킬 (/)"
              onClick={() => {
                setModelPopoverOpen(false);
                setSlashIndex(0);
                setCommandMenuPinned((prev) => !prev);
              }}
            >
              <Icon name="plus" size={16} />
            </button>
            {equippedCount > 0 ? (
              <button
                type="button"
                className="cowork-composer-context-btn"
                aria-label={`연결된 도구 ${equippedCount}건 보기`}
                title="도구 · 내 기억"
                onClick={() => {
                  setModelPopoverOpen(false);
                  setCommandMenuPinned(false);
                  onToggleContext();
                }}
              >
                <Icon name="layers" size={14} />
                <span>도구 {equippedCount}</span>
              </button>
            ) : null}
          </>
        }
        end={
          <button
            type="button"
            className="cowork-model-trigger"
            data-open={modelPopoverOpen ? "" : undefined}
            aria-label="모델 선택"
            aria-expanded={modelPopoverOpen}
            onClick={() => {
              setCommandMenuPinned(false);
              setModelPopoverOpen((prev) => !prev);
            }}
          >
            {activeLlm?.configured && activeLlm.providerType ? (
              <>
                <span className="cowork-provider-dot">
                  {PROVIDER_MONOGRAM[activeLlm.providerType]}
                </span>
                <span className="cowork-model-trigger-name">{activeLlm.model}</span>
              </>
            ) : (
              <>
                <Icon name="warning" size={13} />
                <span className="cowork-model-trigger-name">모델 미설정</span>
              </>
            )}
            <Icon name="chevron-down" size={12} />
          </button>
        }
      />
    </div>
  );
}
