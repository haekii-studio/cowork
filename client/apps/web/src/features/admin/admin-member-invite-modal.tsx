import { useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, Callout, Combobox, Field, Select, useToast } from "@haekii-studio/ui-react";
import {
  buildTeamComboboxOptions,
  normalizeComboboxOptionalValue,
} from "./admin-combobox-options";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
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
        const created = await coworkApi.invitations.create({
          email,
          role: resolvedLegacyRole,
          roleIds: resolvedRoleId ? [resolvedRoleId] : undefined,
          teamId: selectedTeamId || null,
        });
        results.push(created);
      }
      return results;
    },
    onSuccess: (results) => {
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.invitations });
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
      const created = await coworkApi.invitations.create({
        email: firstEmail,
        role: resolvedLegacyRole,
        roleIds: resolvedRoleId ? [resolvedRoleId] : undefined,
        teamId: selectedTeamId || null,
      });
      setCopiedUrl(created.inviteUrl);
      void queryClient.invalidateQueries({ queryKey: coworkQueryKeys.invitations });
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
    <form noValidate className={isMobile ? "flex flex-col flex-1 min-h-0" : "flex flex-col"} onSubmit={handleSubmit}>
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

      <div
        className={
          isMobile
            ? "flex-1 overflow-y-auto px-5 pt-[72px] pb-6 flex flex-col gap-4"
            : "px-0 py-3 flex flex-col gap-3.5"
        }
      >
        {errorMessage ? (
          <Callout color="danger" size="s" role="alert">
            <p className="m-0">{errorMessage}</p>
          </Callout>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="cowork-invite-email-input" className="text-[13px] font-medium text-normal">
            이메일 <span className="text-danger" aria-hidden="true">*</span>
          </label>
          <div
            onClick={() => emailInputRef.current?.focus()}
            data-invalid={errorMessage ? "" : undefined}
            className={`min-h-[calc(2rem*var(--hkui-sys-scale-field))] px-2 py-0.5 rounded-field bg-surface-raised border hover:border-quiet/40 flex flex-wrap items-center gap-1 focus-within:border-brand/70 focus-within:ring-2 focus-within:ring-brand/20 focus-within:bg-surface transition-colors cursor-text ${
              errorMessage ? "border-danger" : "border-surface/85"
            }`}
          >
            {chips.map((chip) => (
              <span
                key={chip}
                className="inline-flex items-center gap-1 h-[calc(2rem*var(--hkui-sys-scale-field)-8px)] pl-2 pr-1 rounded-selector bg-surface border border-surface text-[12px] text-normal"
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
                  className="w-4 h-4 rounded-selector inline-flex items-center justify-center text-quiet hover:text-normal hover:bg-surface-hover active:bg-surface-active"
                >
                  <Icon name="close" size={11} />
                </button>
              </span>
            ))}
            <input
              ref={emailInputRef}
              id="cowork-invite-email-input"
              type="email"
              inputMode="email"
              required
              aria-required="true"
              aria-invalid={errorMessage ? true : undefined}
              autoFocus={!isMobile}
              placeholder="name@company.com (Enter 추가)"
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
              className="flex-1 min-w-[130px] h-[calc(2rem*var(--hkui-sys-scale-field)-6px)] bg-transparent border-0 p-0 text-[13px] text-normal placeholder:text-quiet focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 md:gap-3">
          <Field label="역할" required>
            <Select
              value={resolvedRoleId}
              required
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
          </Field>

          <Field label="팀">
            <Combobox
              key={open ? "invite-team-open" : "invite-team-closed"}
              placeholder="미지정 · 팀 검색"
              value={selectedTeamId || null}
              options={buildTeamComboboxOptions({
                teams,
                currentValue: selectedTeamId,
                noneLabel: "미지정",
              })}
              onValueChange={(next) => setSelectedTeamId(normalizeComboboxOptionalValue(next))}
            />
          </Field>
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
            <Button
              variant="outlined"
              disabled={isCopyingLink}
              onClick={() => void handleCopyInviteLink()}
              className="shrink-0"
            >
              {isCopyingLink ? "생성 중..." : copiedUrl ? "복사됨" : "링크 복사"}
            </Button>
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
            : "px-0 pt-3 pb-0 border-t border-surface flex items-center justify-end gap-2"
        }
      >
        <Button variant="outlined" onClick={handleClose}>
          취소
        </Button>
        <Button
          type="submit"
          variant="accent"
          color="brand"
          disabled={sendMutation.isPending}
          className="flex-1 md:flex-none"
        >
          {sendMutation.isPending ? "보내는 중..." : "초대 보내기"}
        </Button>
      </footer>
    </form>
  );

  return (
    <ResponsiveFormDialog
      id="cowork-invite-member-modal"
      open={open}
      label="멤버 초대"
      onClose={handleClose}
    >
      {content}
    </ResponsiveFormDialog>
  );
}
