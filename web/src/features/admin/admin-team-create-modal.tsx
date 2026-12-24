import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BottomSheet, ModalDialog, useToast } from "@haekii-studio/ui-react";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { TeamView, UserView } from "@/shared/api/types";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { Icon, type IconName } from "@/shared/ui/icon";
import { TeamAppearancePicker } from "./team-appearance-picker";
import {
  buildTeamTreeRows,
  normalizeTeamSlug,
  resolveTeamColorStyle,
  saveTeamExtras,
  type TeamQuickTemplate,
} from "./team-extras-adapter";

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
  const modalRef = useRef<HTMLDialogElement>(null);
  const sheetRef = useRef<HTMLDialogElement>(null);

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

  // 모달이 열릴 때마다 초기 프리셋/상위 팀으로 초기화
  if (open && !prevOpen) {
    setPrevOpen(true);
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

  useEffect(() => {
    const dialog = isMobile ? sheetRef.current : modalRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, isMobile]);

  const treeRows = useMemo(() => buildTeamTreeRows(teams), [teams]);
  const activeUsers = useMemo(
    () => users.filter((u) => u.isActive).sort((a, b) => a.displayName.localeCompare(b.displayName, "ko")),
    [users],
  );

  const colorStyle = resolveTeamColorStyle(colorHex);
  const normalizedSlug = normalizeTeamSlug(slug);
  const previewSlug = normalizedSlug || "team";

  const createMutation = useMutation({
    mutationFn: () =>
      denApi.teams.create({
        name: name.trim(),
        slug: normalizedSlug,
        description: description.trim() || undefined,
        parentId: parentId || null,
        leadUserId: leadUserId || null,
        position: teams.filter((t) => (t.parentId ?? "") === parentId).length,
      }),
    onSuccess: (created) => {
      saveTeamExtras(created.id, { colorHex, icon });
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.teams });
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
    <form className="flex flex-col" onSubmit={handleSubmit}>
      <header className="px-5 md:px-6 pt-3.5 md:pt-6 pb-2.5 md:pb-3 flex items-center justify-between gap-4">
        <h2 className="text-[18px] leading-6 font-semibold tracking-[-0.025em] text-normal">
          새 팀 만들기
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

      <div className="px-5 md:px-6 py-2.5 md:pb-5 flex flex-col gap-3.5 md:gap-4 relative">
        {errorMessage ? (
          <div
            role="alert"
            className="rounded-field bg-danger-quiet border border-danger-border-quiet px-3 py-2 text-[12.5px] text-danger-on-quiet"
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
              className="coop-input h-11 md:h-10 flex-1 min-w-0"
              autoFocus={!isMobile}
            />
          </div>
          {pickerOpen ? (
            <div className="mt-1">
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
                className={isMobile ? "w-full" : "absolute left-0 top-[74px] z-50"}
              />
            </div>
          ) : null}
        </div>

        {/* 슬러그(@) + 실시간 컬러 칩 미리보기 */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] md:text-[13px] font-medium text-normal">슬러그</span>
            <span
              className="inline-flex items-center h-[20px] md:h-[22px] px-2 rounded-selector font-mono text-[11px] md:text-[11.5px] font-medium max-w-[180px] truncate"
              style={{ backgroundColor: colorStyle.bg, color: colorStyle.fg }}
            >
              @{previewSlug}
            </span>
          </div>
          <div className="flex items-center h-11 md:h-10 px-3 rounded-field bg-surface-raised border border-surface/85 hover:border-surface-strong focus-within:bg-surface focus-within:border-brand/70 focus-within:ring-2 focus-within:ring-brand/20 transition-colors">
            <span className="font-mono text-[13px] text-quiet select-none">@</span>
            <input
              type="text"
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
              }}
              placeholder="engineering"
              className="w-full bg-transparent border-0 p-0 font-mono text-[13px] text-normal focus:ring-0 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 md:gap-3">
          <label className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[12.5px] md:text-[13px] font-medium text-normal">상위 팀</span>
            <select
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="coop-select h-11 md:h-10"
            >
              <option value="">없음</option>
              {treeRows.map((row) => (
                <option key={row.team.id} value={row.team.id}>
                  {"\u00A0".repeat(row.depth * 2)}
                  {row.team.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[12.5px] md:text-[13px] font-medium text-normal">팀 리더</span>
            <select
              value={leadUserId}
              onChange={(e) => setLeadUserId(e.target.value)}
              className="coop-select h-11 md:h-10"
            >
              <option value="">미지정</option>
              {activeUsers.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.displayName}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-[12.5px] md:text-[13px] font-medium text-normal">설명</span>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="팀이 맡은 역할이나 범위를 짧게 적어 주세요."
            className="coop-input h-auto py-2 resize-none"
          />
        </label>
      </div>

      <footer className="px-5 md:px-6 pt-3 pb-6 md:py-3.5 border-t border-surface/80 flex items-center md:justify-end gap-2.5 md:gap-2">
        <button
          type="button"
          onClick={onClose}
          className="coop-btn-secondary h-11 md:h-9 px-4"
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

  if (isMobile) {
    return (
      <BottomSheet id="coop-team-create-sheet" ref={sheetRef} label="새 팀 만들기" onClose={onClose}>
        {body}
      </BottomSheet>
    );
  }

  return (
    <ModalDialog
      id="coop-team-create-modal"
      ref={modalRef}
      label="새 팀 만들기"
      size="s"
      onClose={onClose}
    >
      {body}
    </ModalDialog>
  );
}
