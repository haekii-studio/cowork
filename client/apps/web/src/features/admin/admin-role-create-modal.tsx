import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Textarea, useToast } from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { PermissionKey, RoleView } from "@/shared/api/types";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";
import {
  DEFAULT_MEMBER_SEED_KEYS,
  normalizeRoleSlug,
  ROLE_SEED_PRESETS,
  type RoleSeedPresetId,
} from "./role-permissions-model";

export interface AdminRoleCreateModalProps {
  open: boolean;
  roles: readonly RoleView[];
  actorPermissions?: readonly PermissionKey[];
  isOwner?: boolean;
  onClose: () => void;
  onCreated?: (role: RoleView) => void;
}

/**
 * 4-RC / 4-RCM. 새 역할 만들기 (데스크톱 모달 / 모바일 풀페이지).
 */
export function AdminRoleCreateModal({
  open,
  roles,
  actorPermissions = [],
  isOwner = false,
  onClose,
  onCreated,
}: AdminRoleCreateModalProps) {
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [seedPreset, setSeedPreset] = useState<RoleSeedPresetId>("member");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [prevOpen, setPrevOpen] = useState(false);

  if (open && !prevOpen) {
    setPrevOpen(true);
    setName("");
    setSlug("");
    setSlugTouched(false);
    setDescription("");
    setSeedPreset("member");
    setErrorMessage(null);
  } else if (!open && prevOpen) {
    setPrevOpen(false);
  }

  const normalizedSlug = normalizeRoleSlug(slug);

  const resolveSeedPermissions = (): PermissionKey[] => {
    let raw: PermissionKey[] = [];
    if (seedPreset === "member") {
      const memberRole = roles.find((r) => r.isSystem && r.slug === "member");
      raw = memberRole ? [...memberRole.permissions] : [...DEFAULT_MEMBER_SEED_KEYS];
    } else if (seedPreset === "admin") {
      const adminRole = roles.find((r) => r.isSystem && r.slug === "admin");
      raw = adminRole ? [...adminRole.permissions] : [];
    }
    if (isOwner) return raw;
    const held = new Set<PermissionKey>(actorPermissions);
    return raw.filter((key) => held.has(key));
  };

  const createMutation = useMutation({
    mutationFn: () =>
      coworkApi.roles.create({
        name: name.trim(),
        slug: normalizedSlug,
        description: description.trim() || undefined,
        permissions: resolveSeedPermissions(),
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.roles });
      toast.show({ title: `'${created.name}' 역할을 만들었어요.`, color: "success" });
      onCreated?.(created);
      onClose();
    },
    onError: (err) => {
      setErrorMessage(
        err instanceof ProblemDetailsError ? err.message : "역할 만들기에 실패했어요.",
      );
    },
  });

  const handleNameChange = (value: string) => {
    setName(value);
    if (!slugTouched) {
      const ascii = normalizeRoleSlug(value);
      if (ascii) setSlug(ascii);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!name.trim()) {
      setErrorMessage("역할 이름을 입력해 주세요.");
      return;
    }
    if (normalizedSlug.length < 2) {
      setErrorMessage("영문 소문자·숫자·하이픈 2자 이상으로 슬러그를 입력해 주세요.");
      return;
    }
    createMutation.mutate();
  };

  const content = (
    <form className={isMobile ? "flex flex-col flex-1 min-h-0" : "flex flex-col"} onSubmit={handleSubmit}>
      {isMobile ? (
        <header className="cowork-mobile-bar border-b border-surface/70">
          <div className="cowork-mobile-bar-left min-w-0">
            <button
              type="button"
              aria-label="닫기"
              onClick={onClose}
              className="cowork-liquid-glass-btn shrink-0"
            >
              <Icon name="arrow-left" size={18} />
            </button>
            <h2 className="text-[17px] leading-6 font-semibold tracking-[-0.02em] text-normal truncate">
              새 역할 만들기
            </h2>
          </div>
        </header>
      ) : (
        <header className="px-0 pt-0 pb-3 flex items-center justify-between gap-4">
          <h2 className="text-[18px] leading-6 font-semibold tracking-[-0.025em] text-normal">
            새 역할 만들기
          </h2>
          <button
            type="button"
            aria-label="닫기"
            onClick={onClose}
            className="w-8 h-8 rounded-selector bg-surface-lowered text-quiet hover:bg-neutral-quiet hover:text-normal inline-flex items-center justify-center shrink-0 transition-colors"
          >
            <Icon name="close" size={16} />
          </button>
        </header>
      )}

      <div
        className={
          isMobile
            ? "flex-1 overflow-y-auto px-5 pt-[72px] pb-6 flex flex-col gap-4"
            : "px-0 py-2.5 md:pb-4 flex flex-col gap-3.5"
        }
      >
        {isMobile ? (
          <p className="text-[13px] leading-5 text-quiet -mt-1">
            역할을 만든 뒤 영역별 권한 수준을 자유롭게 조절할 수 있어요.
          </p>
        ) : null}

        {errorMessage ? (
          <div
            role="alert"
            className="rounded-field bg-danger-quiet border border-danger-quiet px-3 py-2 text-[12.5px] text-danger-on-quiet"
          >
            {errorMessage}
          </div>
        ) : null}

        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-normal">역할 이름</span>
          <input
            type="text"
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="예: 프로젝트 매니저"
            className="cowork-input h-11 md:h-10"
            autoFocus={!isMobile}
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-normal">슬러그</span>
          <input
            type="text"
            value={slug}
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
            }}
            placeholder="project-manager"
            className="cowork-input h-11 md:h-10 font-mono text-[13px]"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-normal">설명</span>
          <Textarea
            rows={2}
            resize="none"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="이 역할이 맡는 범위를 짧게 적어 주세요."
          />
        </label>

        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-normal">시작 권한</span>
          <div
            role="radiogroup"
            aria-label="시작 권한 프리셋"
            className="hkui-radio-group justify-items-stretch gap-1.5"
          >
            {ROLE_SEED_PRESETS.map((preset) => {
              const selected = seedPreset === preset.id;
              return (
                <label
                  key={preset.id}
                  className={`w-full cursor-pointer rounded-field px-3 py-2.5 flex items-center justify-between gap-3 border transition-colors ${
                    selected
                      ? "bg-neutral-quiet border-neutral-normal"
                      : "bg-surface-raised border-surface/85 hover:bg-surface-lowered"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="radio"
                      name="role-seed-preset"
                      value={preset.id}
                      checked={selected}
                      onChange={() => setSeedPreset(preset.id)}
                      className="shrink-0"
                    />
                    <div className="flex flex-col min-w-0">
                      <span className="text-[13px] font-medium text-normal">{preset.title}</span>
                      <span className="text-[11.5px] leading-4 text-quiet truncate">
                        {preset.description}
                      </span>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-quiet tabular-nums shrink-0">
                    {preset.summary}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      </div>

      <footer
        className={
          isMobile
            ? "px-5 pt-3 pb-6 bg-surface border-t border-surface/80 flex items-center gap-2.5 shrink-0"
            : "px-0 pt-3.5 pb-0 border-t border-surface/80 flex items-center justify-end gap-2"
        }
      >
        <button type="button" onClick={onClose} className="cowork-btn-secondary h-11 md:h-9 px-4">
          취소
        </button>
        <button
          type="submit"
          disabled={createMutation.isPending}
          className="flex-1 md:flex-none inline-flex items-center justify-center h-11 md:h-9 px-4 rounded-field bg-brand text-brand-on-loud text-[13px] font-medium hover:opacity-90 disabled:opacity-55 transition-opacity"
        >
          {createMutation.isPending ? "만드는 중..." : "역할 만들기"}
        </button>
      </footer>
    </form>
  );

  return (
    <ResponsiveFormDialog
      id="cowork-role-create-modal"
      open={open}
      label="새 역할 만들기"
      onClose={onClose}
    >
      {content}
    </ResponsiveFormDialog>
  );
}
