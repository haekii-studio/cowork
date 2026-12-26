import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@haekii-studio/ui-react";
import {
  createDefaultAgentExtras,
  normalizeAgentHandle,
} from "@/features/admin/agent-extras-adapter";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import {
  BOT_AVATAR_COLORS,
  BOT_AVATAR_SHAPES,
  BotAvatar,
  resolveBotColorHex,
} from "@/shared/ui/bot-avatar";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";

export interface AdminAgentCreateModalProps {
  open: boolean;
  onCreated: (botId: string) => void;
  onClose: () => void;
}

/**
 * 관리자 · 새 에이전트 빠른 생성 모달 / 모바일 바텀 시트.
 */
export function AdminAgentCreateModal({
  open,
  onCreated,
  onClose,
}: AdminAgentCreateModalProps) {
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState("blue");
  const [shape, setShape] = useState("cat");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const reset = () => {
    setName("");
    setHandle("");
    setDescription("");
    setColor("blue");
    setShape("cat");
    setErrorMessage(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const createMutation = useMutation({
    mutationFn: () => {
      const defaults = createDefaultAgentExtras("new", name.trim());
      return coworkApi.assistant.createBot({
        scope: "org",
        name: name.trim(),
        description: description.trim(),
        avatarShape: shape,
        avatarColor: color,
        handle: handle.trim() ? normalizeAgentHandle(handle, "agent") : defaults.handle,
        engine: defaults.engine,
        acpEndpoint: defaults.acpEndpoint,
        thinkingLevel: defaults.thinkingLevel,
        invokeScope: defaults.invokeScope,
        coreConnections: defaults.coreConnections,
        disabledEquipmentKeys: defaults.disabledEquipmentKeys,
      });
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.assistantBots });
      toast.show({ title: `'${created.name}' 에이전트를 만들었어요.`, color: "success" });
      reset();
      onCreated(created.id);
    },
    onError: (err) => {
      setErrorMessage(
        err instanceof ProblemDetailsError ? err.message : "에이전트 생성에 실패했어요.",
      );
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!name.trim()) {
      setErrorMessage("에이전트 이름을 입력해 주세요.");
      return;
    }
    createMutation.mutate();
  };

  const hex = resolveBotColorHex(color);

  const content = (
    <form className={isMobile ? "flex flex-col flex-1 min-h-0" : "flex flex-col"} onSubmit={handleSubmit}>
      {isMobile ? (
        <header className="cowork-mobile-bar border-b border-surface/70">
          <div className="cowork-mobile-bar-left min-w-0">
            <button
              type="button"
              aria-label="닫기"
              onClick={handleClose}
              className="cowork-liquid-glass-btn shrink-0"
            >
              <Icon name="arrow-left" size={18} />
            </button>
            <h2 className="text-[17px] leading-6 font-semibold tracking-[-0.02em] text-normal truncate">
              새 에이전트
            </h2>
          </div>
        </header>
      ) : (
        <header className="px-0 pt-0 pb-3 flex items-center justify-between gap-4">
          <h2 className="text-[18px] leading-6 font-semibold tracking-[-0.025em] text-normal">
            새 에이전트
          </h2>
          <button
            type="button"
            aria-label="닫기"
            onClick={handleClose}
            className="w-8 h-8 rounded-selector bg-surface-lowered text-quiet hover:bg-neutral-quiet hover:text-normal inline-flex items-center justify-center shrink-0 transition-colors"
          >
            <Icon name="close" size={16} />
          </button>
        </header>
      )}

      <div className={isMobile ? "flex-1 overflow-y-auto px-5 pt-[72px] pb-6 flex flex-col gap-4" : "px-0 pb-4 md:pb-5 flex flex-col gap-4"}>
        {errorMessage ? (
          <div
            role="alert"
            className="rounded-field bg-danger-quiet border border-danger-quiet px-3 py-2 text-[12.5px] text-danger-on-quiet"
          >
            {errorMessage}
          </div>
        ) : null}

        <div className="rounded-[12px] border border-surface cowork-dot-stage p-4 flex items-center gap-4">
          <div className="relative w-[68px] h-[68px] flex items-center justify-center shrink-0">
            <div
              className="absolute inset-0 rounded-full transition-colors"
              style={{ backgroundColor: `${hex}1a` }}
            />
            <BotAvatar shape={shape} color={color} size="m" mood="idle" className="relative z-10" />
          </div>
          <div className="flex-1 min-w-0 flex flex-col gap-2">
            <div className="grid grid-cols-5 gap-1.5">
              {BOT_AVATAR_COLORS.map((c) => {
                const selected = color === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-label={c.label}
                    aria-pressed={selected}
                    onClick={() => setColor(c.id)}
                    className={
                      selected
                        ? "h-6 rounded-[6px] ring-2 ring-offset-1 ring-brand inline-flex items-center justify-center"
                        : "h-6 rounded-[6px] inline-flex items-center justify-center hover:opacity-90"
                    }
                    style={{ backgroundColor: c.fill }}
                  >
                    {selected ? (
                      <Icon
                        name="check"
                        size={12}
                        className={c.id === "amber" ? "text-normal" : "text-white"}
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-8 gap-1">
              {BOT_AVATAR_SHAPES.slice(0, 8).map((s) => {
                const selected = shape === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    title={s.label}
                    aria-label={`${s.label} 실루엣`}
                    aria-pressed={selected}
                    onClick={() => setShape(s.id)}
                    className={
                      selected
                        ? "h-7 rounded-[6px] bg-brand-quiet border border-brand flex items-center justify-center"
                        : "h-7 rounded-[6px] bg-surface border border-surface flex items-center justify-center hover:bg-surface-lowered"
                    }
                  >
                    <BotAvatar shape={s.id} color={color} size="xs" silhouetteOnly />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[13px] font-medium text-normal">이름</span>
            <input
              type="text"
              autoFocus={!isMobile}
              placeholder="예: 온보딩 도우미"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="cowork-input h-11 md:h-10"
              required
            />
          </label>
          <label className="flex flex-col gap-1.5 min-w-0">
            <div className="flex items-center gap-1">
              <span className="text-[13px] font-medium text-normal">핸들</span>
              <span className="text-[11px] text-quiet">선택</span>
            </div>
            <input
              type="text"
              placeholder="@onboarding"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              className="cowork-input h-11 md:h-10 font-mono text-[13px]"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1.5 min-w-0">
          <div className="flex items-center gap-1">
            <span className="text-[13px] font-medium text-normal">소개</span>
            <span className="text-[11px] text-quiet">선택</span>
          </div>
          <input
            type="text"
            placeholder="예: 문서를 찾아 질문에 답해요."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="cowork-input h-11 md:h-10"
          />
        </label>
      </div>

      <footer className={isMobile ? "px-5 pt-3 pb-6 bg-surface border-t border-surface flex items-center gap-2.5 shrink-0" : "px-0 pt-3.5 pb-0 border-t border-surface flex items-center justify-end gap-2"}>
        <button
          type="button"
          onClick={handleClose}
          className="cowork-btn-secondary h-11 md:h-9 px-4"
        >
          취소
        </button>
        <button
          type="submit"
          disabled={createMutation.isPending}
          className="flex-1 md:flex-none inline-flex items-center justify-center h-11 md:h-9 px-4 rounded-field bg-brand text-brand-on-loud hover:opacity-90 text-[13px] font-medium transition-opacity disabled:opacity-55"
        >
          {createMutation.isPending ? "만드는 중..." : "에이전트 만들기"}
        </button>
      </footer>
    </form>
  );

  return (
    <ResponsiveFormDialog
      id="cowork-create-agent-modal"
      open={open}
      label="새 에이전트"
      onClose={handleClose}
    >
      {content}
    </ResponsiveFormDialog>
  );
}
