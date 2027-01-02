import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, Callout, Field, TextField, useToast } from "@haekii-studio/ui-react";
import {
  createDefaultAgentExtras,
  normalizeAgentHandle,
} from "@/features/admin/agent-extras-adapter";
import { fellowApi, fellowQueryKeys } from "@/shared/api/fellow-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import {
  CrewAvatarPicker,
  type CrewAvatarValue,
} from "@/shared/ui/crew-avatar-picker";
import { pickGlyphMemberBySeed } from "@/shared/ui/crew-avatars";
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
  const [avatar, setAvatar] = useState<CrewAvatarValue>({
    member: "asterisk",
    style: "3d",
    bgColor: "#7C5CE7",
    avatarUrl: null,
    dominantColor: null,
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const reset = () => {
    setName("");
    setHandle("");
    setDescription("");
    setAvatar({
      member: pickGlyphMemberBySeed(`agent-${Date.now()}`),
      style: "3d",
      bgColor: "#7C5CE7",
      avatarUrl: null,
      dominantColor: null,
    });
    setErrorMessage(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const createMutation = useMutation({
    mutationFn: () => {
      const defaults = createDefaultAgentExtras("new", name.trim());
      return fellowApi.assistant.createBot({
        scope: "org",
        name: name.trim(),
        description: description.trim(),
        avatarShape: avatar.member,
        avatarColor: avatar.bgColor,
        avatarStyle: avatar.style,
        avatarUrl: avatar.avatarUrl,
        avatarDominantColor: avatar.dominantColor,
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
      void queryClient.invalidateQueries({ queryKey: fellowQueryKeys.assistantBots });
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

  const content = (
    <form noValidate className={isMobile ? "flex flex-col flex-1 min-h-0" : "flex flex-col"} onSubmit={handleSubmit}>
      {isMobile ? (
        <header className="fellow-mobile-bar border-b border-surface/70">
          <div className="fellow-mobile-bar-left min-w-0">
            <button
              type="button"
              aria-label="닫기"
              onClick={handleClose}
              className="fellow-liquid-glass-btn shrink-0"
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
          <Button
            variant="plain"
            size="m"
            aria-label="닫기"
            onClick={handleClose}
            className="rounded-selector bg-surface-lowered text-quiet hover:text-normal shrink-0"
          >
            <Icon name="close" size={16} />
          </Button>
        </header>
      )}

      <div className={isMobile ? "flex-1 overflow-y-auto px-5 pt-[72px] pb-6 flex flex-col gap-4" : "px-0 py-3 flex flex-col gap-3.5"}>
        {errorMessage ? (
          <Callout color="danger" size="s" role="alert">
            <p className="m-0">{errorMessage}</p>
          </Callout>
        ) : null}

        <CrewAvatarPicker
          crew="glyph"
          compact
          displayName={name || "새 에이전트"}
          value={avatar}
          onChange={setAvatar}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Field
            label="이름"
            required
            invalid={Boolean(errorMessage && !name.trim())}
          >
            <TextField
              type="text"
              autoFocus={!isMobile}
              placeholder="예: 온보딩 도우미"
              value={name}
              invalid={Boolean(errorMessage && !name.trim())}
              onChange={(e) => {
                setName(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
            />
          </Field>
          <Field label="핸들">
            <TextField
              type="text"
              placeholder="@onboarding"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
            />
          </Field>
        </div>

        <Field label="소개">
          <TextField
            type="text"
            placeholder="예: 문서 검색 · 질의응답"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
      </div>

      <footer className={isMobile ? "px-5 pt-3 pb-6 bg-surface border-t border-surface flex items-center gap-2.5 shrink-0" : "px-0 pt-3 pb-0 border-t border-surface flex items-center justify-end gap-2"}>
        <Button variant="outlined" onClick={handleClose}>
          취소
        </Button>
        <Button
          type="submit"
          variant="accent"
          color="brand"
          disabled={createMutation.isPending}
          className="flex-1 md:flex-none"
        >
          {createMutation.isPending ? "만드는 중..." : "에이전트 만들기"}
        </Button>
      </footer>
    </form>
  );

  return (
    <ResponsiveFormDialog
      id="fellow-create-agent-modal"
      open={open}
      label="새 에이전트"
      onClose={handleClose}
    >
      {content}
    </ResponsiveFormDialog>
  );
}
