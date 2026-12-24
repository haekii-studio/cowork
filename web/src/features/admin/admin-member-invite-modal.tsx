import { useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Combobox, Select, useToast } from "@haekii-studio/ui-react";
import { saveInviteTeamHint } from "@/features/admin/member-extras-adapter";
import {
  buildTeamComboboxOptions,
  normalizeComboboxOptionalValue,
} from "./admin-combobox-options";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type { RoleView, TeamView, UserRole } from "@/shared/api/types";
import { useIsMobile } from "@/shared/lib/use-is-mobile";
import { Icon } from "@/shared/ui/icon";
import { ResponsiveFormDialog } from "@/shared/ui/responsive-form-dialog";

export interface AdminMemberInviteModalProps {
  open: boolean;
  roles: RoleView[];
  teams: TeamView[];
  onClose: () => void;
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/**
 * 4-F / 4-FM. 관리자 · 멤버 초대 (데스크톱 모달 / 모바일 풀페이지).
 * 이메일 칩 입력, 역할/팀 선택, 초대 링크 생성 및 복사를 실제 invitations API에 연동합니다.
 */
export function AdminMemberInviteModal({
  open,
  roles,
  teams,
  onClose,
}: AdminMemberInviteModalProps) {
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const toast = useToast();
  const emailInputRef = useRef<HTMLInputElement>(null);

  const assignableRoles = useMemo(
    () => roles.filter((r) => !(r.isSystem && r.slug === "owner")),
    [roles],
  );
  const defaultRoleId = useMemo(() => {
    const member = assignableRoles.find((r) => r.isSystem && r.slug === "member");
    return member?.id ?? assignableRoles[0]?.id ?? "";
  }, [assignableRoles]);

  const [chips, setChips] = useState<string[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [selectedTeamId, setSelectedTeamId] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [isCopyingLink, setIsCopyingLink] = useState(false);

  const resolvedRoleId = selectedRoleId || defaultRoleId;
  const resolvedRole = assignableRoles.find((r) => r.id === resolvedRoleId);
  const resolvedRoleName = resolvedRole?.name ?? "멤버";
  const resolvedLegacyRole: UserRole =
    resolvedRole?.slug === "admin" ? "admin" : "member";

  const resetState = () => {
    setChips([]);
    setInputValue("");
    setSelectedRoleId("");
    setSelectedTeamId("");
    setErrorMessage(null);
    setCopiedUrl(null);
    setIsCopyingLink(false);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const commitChip = (raw: string) => {
    const cleaned = raw.trim().replace(/,+$/, "").trim();
    if (!cleaned) return false;
    if (!isValidEmail(cleaned)) {
      setErrorMessage("올바른 이메일 주소를 입력해 주세요.");
      return false;
    }
    setErrorMessage(null);
    setChips((prev) => {
      if (prev.some((item) => item.toLowerCase() === cleaned.toLowerCase())) {
        return prev;
      }
      return [...prev, cleaned];
    });
    setInputValue("");
    setCopiedUrl(null);
    return true;
  };

  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      if (inputValue.trim()) {
        e.preventDefault();
        commitChip(inputValue);
      }
    } else if (e.key === "Backspace" && !inputValue && chips.length > 0) {
      setChips((prev) => prev.slice(0, -1));
      setCopiedUrl(null);
    }
  };

  const collectEmails = (): string[] => {
    const list = [...chips];
    const pending = inputValue.trim().replace(/,+$/, "").trim();
    if (pending) {
      if (!isValidEmail(pending)) {
        setErrorMessage("올바른 이메일 주소를 입력해 주세요.");
        return [];
      }
      if (!list.some((item) => item.toLowerCase() === pending.toLowerCase())) {
        list.push(pending);
      }
    }
    return list;
  };

  const sendMutation = useMutation({
    mutationFn: async (emails: string[]) => {
      const results = [];
      for (const email of emails) {
        const created = await denApi.invitations.create({
          email,
          role: resolvedLegacyRole,
          roleIds: resolvedRoleId ? [resolvedRoleId] : undefined,
        });
        if (selectedTeamId) {
          saveInviteTeamHint(email, selectedTeamId);
        }
        results.push(created);
      }
      return results;
    },
    onSuccess: (results) => {
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.invitations });
      const deliveredCount = results.filter((r) => r.delivered).length;
      if (results.length === 1 && !results[0]!.delivered) {
        setCopiedUrl(results[0]!.inviteUrl);
        toast.show({
          title: "초대 링크를 만들었어요. 링크 복사로 공유해 주세요.",
          color: "success",
        });
        return;
      }
      toast.show({
        title:
          deliveredCount > 0
            ? `${results.length}명에게 초대장을 보냈어요.`
            : `${results.length}개의 초대 링크를 만들었어요.`,
        color: "success",
      });
      handleClose();
    },
    onError: (err) => {
      setErrorMessage(
        err instanceof ProblemDetailsError ? err.message : "초대장 발송에 실패했어요.",
      );
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    const emails = collectEmails();
    if (emails.length === 0) {
      if (!inputValue.trim()) {
        setErrorMessage("초대할 이메일을 입력해 주세요.");
      }
      emailInputRef.current?.focus();
      return;
    }
    sendMutation.mutate(emails);
  };

  const handleCopyInviteLink = async () => {
    setErrorMessage(null);
    if (copiedUrl) {
      try {
        await navigator.clipboard.writeText(copiedUrl);
        toast.show({ title: "초대 링크를 복사했어요.", color: "success" });
      } catch {
        toast.show({ title: "클립보드 복사에 실패했어요.", color: "danger" });
      }
      return;
    }
    const emails = collectEmails();
    if (emails.length === 0) {
      emailInputRef.current?.focus();
      toast.show({
        title: "초대 링크를 만들 이메일을 먼저 입력해 주세요.",
        color: "neutral",
      });
      return;
    }
    const firstEmail = emails[0]!;
    setIsCopyingLink(true);
    try {
      const created = await denApi.invitations.create({
        email: firstEmail,
        role: resolvedLegacyRole,
        roleIds: resolvedRoleId ? [resolvedRoleId] : undefined,
      });
      if (selectedTeamId) {
        saveInviteTeamHint(firstEmail, selectedTeamId);
      }
      setCopiedUrl(created.inviteUrl);
      void queryClient.invalidateQueries({ queryKey: denQueryKeys.invitations });
      try {
        await navigator.clipboard.writeText(created.inviteUrl);
        toast.show({ title: "초대 링크를 복사했어요.", color: "success" });
      } catch {
        toast.show({ title: "초대 링크를 만들었어요.", color: "success" });
      }
    } catch (err) {
      setErrorMessage(
        err instanceof ProblemDetailsError ? err.message : "초대 링크 생성에 실패했어요.",
      );
    } finally {
      setIsCopyingLink(false);
    }
  };

  const content = (
    <form className={isMobile ? "flex flex-col flex-1 min-h-0" : "flex flex-col"} onSubmit={handleSubmit}>
      {isMobile ? (
        <header className="coop-mobile-bar border-b border-surface/70">
          <div className="coop-mobile-bar-left min-w-0">
            <button
              type="button"
              aria-label="닫기"
              onClick={handleClose}
              className="coop-liquid-glass-btn shrink-0"
            >
              <Icon name="arrow-left" size={18} />
            </button>
            <h2 className="text-[17px] leading-6 font-semibold tracking-[-0.02em] text-normal truncate">
              멤버 초대
            </h2>
          </div>
        </header>
      ) : (
        <header className="px-0 pt-0 pb-3 flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1 min-w-0">
            <h2 className="text-[18px] leading-6 font-semibold tracking-[-0.025em] text-normal">
              멤버 초대
            </h2>
            <p className="text-[13px] leading-5 text-quiet break-keep">
              이메일로 초대장을 보내거나 초대 링크를 공유해요.
            </p>
          </div>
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

      <div
        className={
          isMobile
            ? "flex-1 overflow-y-auto px-5 pt-[72px] pb-6 flex flex-col gap-4"
            : "px-0 py-3 md:py-4 flex flex-col gap-3.5 md:gap-4"
        }
      >
        {errorMessage ? (
          <div
            role="alert"
            className="rounded-field bg-danger-quiet border border-danger-quiet px-3 py-2 text-[12.5px] text-danger-on-quiet"
          >
            {errorMessage}
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="coop-invite-email-input" className="text-[13px] font-medium text-normal">
            이메일
          </label>
          <div
            onClick={() => emailInputRef.current?.focus()}
            className="min-h-[44px] px-2.5 py-2 rounded-field bg-surface-raised border border-surface/85 hover:border-quiet/40 flex flex-wrap items-center gap-1.5 focus-within:border-brand/70 focus-within:ring-2 focus-within:ring-brand/20 focus-within:bg-surface transition-colors cursor-text"
          >
            {chips.map((chip) => (
              <span
                key={chip}
                className="inline-flex items-center gap-1.5 h-7 pl-2.5 pr-1.5 rounded-selector bg-surface border border-surface text-[12.5px] text-normal"
              >
                <span className="truncate max-w-[200px]">{chip}</span>
                <button
                  type="button"
                  aria-label={`${chip} 제거`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setChips((prev) => prev.filter((item) => item !== chip));
                    setCopiedUrl(null);
                  }}
                  className="w-4 h-4 rounded-selector inline-flex items-center justify-center text-quiet hover:text-normal hover:bg-surface-lowered"
                >
                  <Icon name="close" size={11} />
                </button>
              </span>
            ))}
            <input
              ref={emailInputRef}
              id="coop-invite-email-input"
              type="email"
              inputMode="email"
              autoFocus={!isMobile}
              placeholder="이메일 입력 후 Enter"
              value={inputValue}
              onChange={(e) => {
                setInputValue(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              onKeyDown={handleInputKeyDown}
              onBlur={() => {
                if (inputValue.trim() && isValidEmail(inputValue)) {
                  commitChip(inputValue);
                }
              }}
              className="flex-1 min-w-[130px] h-7 bg-transparent border-0 p-0 text-[13.5px] text-normal placeholder:text-quiet focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 md:gap-3">
          <label className="flex flex-col gap-1.5 min-w-0">
            <span className="text-[13px] font-medium text-normal">역할</span>
            <Select
              value={resolvedRoleId}
              onChange={(e) => {
                setSelectedRoleId(e.target.value);
                setCopiedUrl(null);
              }}
            >
              {assignableRoles.length === 0 ? (
                <option value="">멤버</option>
              ) : (
                assignableRoles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))
              )}
            </Select>
          </label>

          <div className="flex flex-col gap-1.5 min-w-0">
            <div className="flex items-center gap-1">
              <span className="text-[13px] font-medium text-normal">팀</span>
              <span className="text-[11px] text-quiet">선택</span>
            </div>
            <Combobox
              key={open ? "invite-team-open" : "invite-team-closed"}
              label="팀"
              placeholder="미지정 · 팀 검색"
              value={selectedTeamId || null}
              options={buildTeamComboboxOptions({
                teams,
                currentValue: selectedTeamId,
                noneLabel: "미지정",
              })}
              onValueChange={(next) => setSelectedTeamId(normalizeComboboxOptionalValue(next))}
            />
          </div>
        </div>

        <div className="border-t border-surface pt-3 md:pt-3.5">
          <div className="rounded-field bg-surface-lowered px-3 py-2.5 flex items-center justify-between gap-2.5 md:gap-3">
            <div className="flex items-center gap-2 md:gap-2.5 min-w-0">
              <Icon name="copy" size={16} className="text-quiet shrink-0" />
              <div className="flex flex-col min-w-0">
                <span className="text-[12.5px] font-medium text-normal truncate">
                  초대 링크로 바로 합류
                </span>
                <span className="text-[11.5px] leading-4 text-quiet truncate">
                  7일 후 만료 · {resolvedRoleName} 역할로 가입돼요
                </span>
              </div>
            </div>
            <button
              type="button"
              disabled={isCopyingLink}
              onClick={() => void handleCopyInviteLink()}
              className={`h-8 px-2.5 rounded-selector bg-surface border border-surface hover:bg-surface-raised text-[12px] font-medium transition-colors shrink-0 ${
                copiedUrl ? "text-normal" : "text-normal"
              }`}
            >
              {isCopyingLink ? "생성 중..." : copiedUrl ? "복사됨" : "링크 복사"}
            </button>
          </div>
          {copiedUrl ? (
            <p className="mt-2 font-mono text-[11px] leading-4 text-quiet truncate px-1">
              {copiedUrl}
            </p>
          ) : null}
        </div>
      </div>

      <footer
        className={
          isMobile
            ? "shrink-0 px-5 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] bg-surface border-t border-surface flex items-center gap-2.5"
            : "px-0 pt-3.5 pb-0 border-t border-surface flex items-center justify-end gap-2"
        }
      >
        <button
          type="button"
          onClick={handleClose}
          className="coop-btn-secondary h-11 md:h-9 px-4"
        >
          취소
        </button>
        <button
          type="submit"
          disabled={sendMutation.isPending}
          className="flex-1 md:flex-none inline-flex items-center justify-center h-11 md:h-9 px-4 rounded-field bg-brand text-brand-on-loud hover:opacity-90 text-[13px] font-medium transition-opacity disabled:opacity-55 disabled:cursor-not-allowed"
        >
          {sendMutation.isPending ? "보내는 중..." : "초대 보내기"}
        </button>
      </footer>
    </form>
  );

  return (
    <ResponsiveFormDialog
      id="coop-invite-member-modal"
      open={open}
      label="멤버 초대"
      onClose={handleClose}
    >
      {content}
    </ResponsiveFormDialog>
  );
}
