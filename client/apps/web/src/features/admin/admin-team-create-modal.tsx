import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Combobox, Textarea, useToast } from "@haekii-studio/ui-react";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import {
  normalizeTeamSlug,
  resolveTeamColorStyle,
  type TeamQuickTemplate,
} from "./team-extras-adapter";
import { ProblemDetailsError } from "@/shared/api/http";
import type { TeamView, UserView } from "@/shared/api/types";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { Icon, type IconName } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";
import {
  buildTeamComboboxOptions,
  buildUserComboboxOptions,
  normalizeComboboxOptionalValue,
} from "./admin-combobox-options";
import { TeamAppearancePicker } from "./team-appearance-picker";

export interface AdminTeamCreateModalProps {
  open: boolean;
  teams: readonly TeamView[];
  users: readonly UserView[];
  defaultParentId?: string | null;
  initialPreset?: TeamQuickTemplate | null;
  onClose: () => void;
  onCreated?: (team: TeamView) => void;
}

/**
 * 4-TC / 4-TCM. 새 팀 만들기 모달(데스크톱 L2 Glass) / 바텀 시트(모바일).
 * 컬러·아이콘 트리거 + 실시간 @slug 컬러 칩 미리보기 + 상위 팀 · 팀 리더 · 설명.
 */
export function AdminTeamCreateModal({
  open,
  teams,
  users,
  defaultParentId = null,
  initialPreset = null,
  onClose,
  onCreated,
}: AdminTeamCreateModalProps) {
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [parentId, setParentId] = useState<string>("");
  const [leadUserId, setLeadUserId] = useState<string>("");
  const [description, setDescription] = useState("");
  const [colorHex, setColorHex] = useState("#2563EB");
  const [icon, setIcon] = useState<IconName | null>("globe");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [prevOpen, setPrevOpen] = useState(false);
  const [openSeq, setOpenSeq] = useState(0);

  // 모달이 열릴 때마다 초기 프리셋/상위 팀으로 초기화
  if (open && !prevOpen) {
    setPrevOpen(true);
    setOpenSeq((n) => n + 1);
    setName(initialPreset?.name ?? "");
    setSlug(initialPreset?.slug ?? "");
    setSlugTouched(Boolean(initialPreset?.slug));
    setParentId(defaultParentId ?? "");
    setLeadUserId("");
    setDescription(initialPreset?.description ?? "");
    setColorHex(initialPreset?.colorHex ?? "#2563EB");
    setIcon(initialPreset?.icon ?? "globe");
    setPickerOpen(false);
    setErrorMessage(null);
  } else if (!open && prevOpen) {
    setPrevOpen(false);
    setPickerOpen(false);
  }

  const colorStyle = resolveTeamColorStyle(colorHex);
  const normalizedSlug = normalizeTeamSlug(slug);
  const previewSlug = normalizedSlug || "team";

  const createMutation = useMutation({
    mutationFn: () =>
      coworkApi.teams.create({
        name: name.trim(),
        slug: normalizedSlug,
        description: description.trim() || undefined,
        colorHex,
        icon,
        parentId: parentId || null,
        leadUserId: leadUserId || null,
        position: teams.filter((t) => (t.parentId ?? "") === parentId).length,
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.teams });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.users });
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.messagingDirectory });
      toast.show({ title: `'${created.name}' 팀을 만들었어요.`, color: "success" });
      onCreated?.(created);
      onClose();
    },
    onError: (err) => {
      setErrorMessage(
        err instanceof ProblemDetailsError ? err.message : "팀 만들기에 실패했어요.",
      );
    },
  });

  const handleNameChange = (value: string) => {
    setName(value);
    if (!slugTouched) {
      const ascii = normalizeTeamSlug(value);
      if (ascii) setSlug(ascii);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!name.trim()) {
      setErrorMessage("팀 이름을 입력해 주세요.");
      return;
    }
    if (!normalizedSlug) {
      setErrorMessage("영문 소문자·숫자·하이픈으로 슬러그를 입력해 주세요.");
      return;
    }
    createMutation.mutate();
  };

  const body = (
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
              새 팀 만들기
            </h2>
          </div>
        </header>
      ) : (
        <header className="px-0 pt-0 pb-3 flex items-center justify-between gap-4">
          <h2 className="text-[18px] leading-6 font-semibold tracking-[-0.025em] text-normal">
            새 팀 만들기
          </h2>
          <button
            type="button"
            aria-label="닫기"
            onClick={onClose}
            className="w-8 h-8 rounded-selector bg-surface-lowered text-quiet hover:bg-surface-hover active:bg-surface-active hover:text-normal inline-flex items-center justify-center shrink-0 transition-colors"
          >
            <Icon name="close" size={16} />
          </button>
        </header>
      )}

      <div className={isMobile ? "flex-1 overflow-y-auto px-5 pt-[72px] pb-6 flex flex-col gap-4 relative" : "px-0 py-3 flex flex-col gap-3.5 relative"}>
        {errorMessage ? (
          <div
            role="alert"
            className="rounded-field bg-danger-quiet border border-danger-quiet px-3 py-2 text-[12.5px] text-danger-on-quiet"
          >
            {errorMessage}
          </div>
        ) : null}

        {/* 아이콘·컬러 트리거 + 팀 이름 */}
        <div className="flex flex-col gap-1.5 relative">
          <span className="text-[12.5px] md:text-[13px] font-medium text-normal">팀 이름</span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              data-team-picker-trigger=""
              aria-label="컬러 및 아이콘 선택"
              aria-expanded={pickerOpen}
              onClick={() => setPickerOpen((prev) => !prev)}
              className="w-11 h-11 md:w-10 md:h-10 rounded-[10px] inline-flex items-center justify-center shrink-0 border border-surface/75 transition-transform hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              style={{ backgroundColor: colorStyle.bg }}
            >
              {icon ? (
                <Icon name={icon} size={isMobile ? 19 : 18} style={{ color: colorStyle.solid }} />
              ) : (
                <span
                  className="w-3 h-3 rounded-full"
                  style={{ backgroundColor: colorStyle.solid }}
                  aria-hidden="true"
                />
              )}
            </button>
            <input
              type="text"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="예: 개발팀"
              className="cowork-input h-11 md:h-10 flex-1 min-w-0"
              autoFocus={!isMobile}
            />
          </div>
          {pickerOpen ? (
            <TeamAppearancePicker
              open={pickerOpen}
              slug={previewSlug}
              colorHex={colorHex}
              icon={icon}
              onChange={(next) => {
                setColorHex(next.colorHex);
                setIcon(next.icon);
              }}
              onClose={() => setPickerOpen(false)}
              className={
                isMobile
                  ? "absolute left-0 right-0 top-[calc(100%+6px)] z-50 w-full"
                  : "absolute left-0 top-[calc(100%+6px)] z-50"
              }
            />
          ) : null}
        </div>

        {/* 슬러그(@) + 실시간 컬러 칩 미리보기 */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] md:text-[13px] font-medium text-normal">슬러그</span>
            <span
              className="inline-flex items-center h-[20px] md:h-[22px] px-2 rounded-selector text-[11px] md:text-[11.5px] font-medium max-w-[180px] truncate"
              style={{ backgroundColor: colorStyle.bg, color: colorStyle.fg }}
            >
              @{previewSlug}
            </span>
          </div>
          <div className="flex items-center h-11 md:h-10 px-3 rounded-field bg-surface-raised border border-surface/85 hover:border-neutral-normal focus-within:bg-surface focus-within:border-brand/70 focus-within:ring-2 focus-within:ring-brand/20 transition-colors">
            <span className="text-[13px] text-quiet select-none">@</span>
            <input
              type="text"
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
              }}
              placeholder="engineering"
              className="w-full bg-transparent border-0 p-0 text-[13px] text-normal focus:ring-0 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 md:gap-3">
          <div className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[12.5px] md:text-[13px] font-medium text-normal">상위 팀</span>
            <Combobox
              key={`parent-${openSeq}`}
              label="상위 팀"
              placeholder="없음 · 팀 검색"
              value={parentId || null}
              options={buildTeamComboboxOptions({
                teams,
                currentValue: parentId,
                noneLabel: "없음",
              })}
              onValueChange={(next) => setParentId(normalizeComboboxOptionalValue(next))}
            />
          </div>

          <div className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[12.5px] md:text-[13px] font-medium text-normal">팀 리더</span>
            <Combobox
              key={`lead-${openSeq}`}
              label="팀 리더"
              placeholder="미지정 · 이름 검색"
              value={leadUserId || null}
              options={buildUserComboboxOptions({
                users,
                currentValue: leadUserId,
              })}
              onValueChange={(next) => setLeadUserId(normalizeComboboxOptionalValue(next))}
            />
          </div>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-[12.5px] md:text-[13px] font-medium text-normal">설명</span>
          <Textarea
            rows={2}
            resize="none"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="팀이 맡은 역할이나 범위를 짧게 적어 주세요."
          />
        </label>
      </div>

      <footer className={isMobile ? "px-5 pt-3 pb-6 bg-surface border-t border-surface/80 flex items-center gap-2.5 shrink-0" : "px-0 pt-3 pb-0 border-t border-surface/80 flex items-center justify-end gap-2"}>
        <button
          type="button"
          onClick={onClose}
          className="cowork-btn-secondary h-11 md:h-9 px-4"
        >
          취소
        </button>
        <button
          type="submit"
          disabled={createMutation.isPending}
          className="flex-1 md:flex-none inline-flex items-center justify-center h-11 md:h-9 px-5 rounded-field bg-brand text-brand-on-loud text-[13px] font-medium hover:opacity-90 disabled:opacity-55 transition-opacity"
        >
          {createMutation.isPending ? "만드는 중..." : "팀 만들기"}
        </button>
      </footer>
    </form>
  );

  return (
    <ResponsiveFormDialog
      id="cowork-team-create-modal"
      open={open}
      label="새 팀 만들기"
      onClose={onClose}
    >
      {body}
    </ResponsiveFormDialog>
  );
}
