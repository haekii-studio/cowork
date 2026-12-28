import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Callout, Spinner, useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/shared/model/branding-sync";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { getRoleLabel } from "@/shared/lib/permissions";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_PLACEHOLDER,
  validateNewPassword,
} from "@/shared/lib/password-policy";
import { CoworkEntryBrandMark, EntryStageShell } from "@/shared/ui/entry-stage-shell";

export const Route = createFileRoute("/invite/$token")({
  component: InviteAcceptPage,
});

/**
 * 초대 수락 화면 (/invite/$token, Stitch V2 2 / 2-M).
 */
function InviteAcceptPage() {
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const branding = useWorkspaceBranding();

  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isPreview = token === "preview";

  const inspectQuery = useQuery({
    queryKey: ["invitation", "public", token],
    queryFn: () => coworkApi.invitations.inspect(token),
    enabled: !isPreview,
    retry: false,
  });

  const inviteData = isPreview
    ? {
        valid: true,
        email: "seoyeon@example.org",
        role: "member" as const,
      }
    : inspectQuery.data;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPreview) {
      toast.show({
        title: `${displayName.trim() || "새 멤버"}님, ${branding.name}에 오신 걸 환영해요`,
        color: "success",
      });
      await navigate({ to: "/" });
      return;
    }
    setSubmitError(null);
    const passwordError = validateNewPassword(password);
    if (passwordError) {
      setSubmitError(passwordError);
      return;
    }
    setSubmitting(true);
    try {
      const user = await coworkApi.invitations.accept(token, {
        displayName: displayName.trim(),
        password,
      });
      queryClient.setQueryData(coworkQueryKeys.me, user);
      toast.show({
        title: `${user.displayName}님, 워크스페이스에 합류했어요`,
        color: "success",
      });
      await navigate({ to: "/" });
    } catch (err) {
      setSubmitError(
        err instanceof ProblemDetailsError
          ? err.message
          : "초대 수락 중 오류가 발생했어요.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <EntryStageShell
      ariaLabel="초대 수락"
      tall
      mobileBannerHeight={188}
      mobileOverlapClass="-mt-6"
      footer={
        <div className="flex items-center gap-2 shrink-0">
          <CoworkEntryBrandMark branding={branding} />
          <span className="text-[13px] font-medium text-normal truncate">{branding.name}</span>
        </div>
      }
    >
      <header>
        <h1 className="text-[24px] leading-[32px] md:text-[26px] md:leading-[34px] font-semibold tracking-[-0.025em] text-normal break-keep text-balance">
          {branding.name}에 오신 걸
          <br />
          환영해요
        </h1>
      </header>

      {!isPreview && inspectQuery.isLoading ? (
        <div className="py-6 flex items-center gap-2">
          <Spinner label="초대장 확인 중" />
        </div>
      ) : (!isPreview && inspectQuery.isError) || !inviteData || !inviteData.valid ? (
        <div className="flex flex-col gap-4">
          <Callout color="danger" size="s" role="alert">
            <p>
              {inspectQuery.error instanceof ProblemDetailsError
                ? inspectQuery.error.message
                : "만료되었거나 유효하지 않은 초대 링크예요."}
            </p>
          </Callout>
          <Link to="/login" className="cowork-btn-secondary h-11 w-full text-[14px]">
            로그인 화면으로 이동
          </Link>
        </div>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(e)}>
          {submitError ? (
            <Callout color="danger" size="s" role="alert">
              <p>{submitError}</p>
            </Callout>
          ) : null}

          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-field bg-surface-lowered">
            <span className="text-[12.5px] text-normal truncate">{inviteData.email}</span>
            <span className="text-[12px] font-medium px-2 py-0.5 rounded-selector bg-brand-quiet text-normal shrink-0">
              {inviteData.role === "member" ? "멤버" : getRoleLabel(inviteData.role)}
            </span>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-normal">이름</span>
            <input
              type="text"
              className="cowork-input h-12 md:h-11 px-4 md:px-3.5"
              placeholder="예: 이서연"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-normal">비밀번호</span>
            <input
              type="password"
              minLength={PASSWORD_MIN_LENGTH}
              maxLength={PASSWORD_MAX_LENGTH}
              autoComplete="new-password"
              className="cowork-input h-12 md:h-11 px-4 md:px-3.5"
              placeholder={PASSWORD_PLACEHOLDER}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>

          <div className="flex flex-col gap-3 pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 md:h-11 px-5 rounded-field bg-brand text-brand-on-loud text-[14px] font-medium inline-flex items-center justify-center transition-opacity hover:opacity-90 disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
            >
              {submitting ? "가입하는 중..." : "계정 만들고 시작하기"}
            </button>

            <p className="text-[12px] text-quiet text-center break-keep">
              이미 계정이 있나요?{" "}
              <Link to="/login" className="text-normal font-medium underline-offset-2 hover:underline">
                로그인
              </Link>
            </p>
          </div>
        </form>
      )}
    </EntryStageShell>
  );
}
