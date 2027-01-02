import { useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Callout, Field, Spinner, TextField, useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/shared/model/branding-sync";
import { fellowApi, fellowQueryKeys } from "@/shared/api/fellow-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { getRoleLabel } from "@/shared/lib/permissions";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_PLACEHOLDER,
  validateNewPassword,
} from "@/shared/lib/password-policy";
import { FellowEntryBrandMark, EntryStageShell } from "@/shared/ui/entry-stage-shell";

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
  const [fieldErrors, setFieldErrors] = useState<{ displayName?: string; password?: string }>({});
  const [submitting, setSubmitting] = useState(false);
  const displayNameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const isPreview = token === "preview";

  const inspectQuery = useQuery({
    queryKey: ["invitation", "public", token],
    queryFn: () => fellowApi.invitations.inspect(token),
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
    const nextErrors: { displayName?: string; password?: string } = {};
    if (!displayName.trim()) nextErrors.displayName = "이름을 입력해 주세요.";
    const passwordError = validateNewPassword(password);
    if (passwordError) nextErrors.password = passwordError;
    if (nextErrors.displayName || nextErrors.password) {
      setFieldErrors(nextErrors);
      if (nextErrors.displayName) displayNameRef.current?.focus();
      else passwordRef.current?.focus();
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      const user = await fellowApi.invitations.accept(token, {
        displayName: displayName.trim(),
        password,
      });
      queryClient.setQueryData(fellowQueryKeys.me, user);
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
          <FellowEntryBrandMark branding={branding} />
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
          <Button variant="outlined" size="l" className="w-full" render={<Link to="/login" />}>
            로그인 화면으로 이동
          </Button>
        </div>
      ) : (
        <form noValidate className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(e)}>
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

          <Field label="이름" required invalid={Boolean(fieldErrors.displayName)} error={fieldErrors.displayName}>
            <TextField
              ref={displayNameRef}
              type="text"
              size="l"
              placeholder="예: 이서연"
              value={displayName}
              invalid={Boolean(fieldErrors.displayName)}
              onChange={(e) => {
                setDisplayName(e.target.value);
                if (fieldErrors.displayName) setFieldErrors((prev) => ({ ...prev, displayName: undefined }));
              }}
            />
          </Field>

          <Field label="비밀번호" required invalid={Boolean(fieldErrors.password)} error={fieldErrors.password}>
            <TextField
              ref={passwordRef}
              type="password"
              minLength={PASSWORD_MIN_LENGTH}
              maxLength={PASSWORD_MAX_LENGTH}
              autoComplete="new-password"
              size="l"
              placeholder={PASSWORD_PLACEHOLDER}
              value={password}
              invalid={Boolean(fieldErrors.password)}
              onChange={(e) => {
                setPassword(e.target.value);
                if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: undefined }));
              }}
            />
          </Field>

          <div className="flex flex-col gap-3 pt-1">
            <Button
              type="submit"
              variant="accent"
              color="brand"
              size="l"
              disabled={submitting}
              className="w-full"
            >
              {submitting ? "가입하는 중..." : "계정 만들고 시작하기"}
            </Button>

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
