import { useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Callout, Field, TextField, useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/shared/model/branding-sync";
import {
  getActiveHostProfile,
  hasUsableActiveHost,
  saveActiveHostSession,
} from "@/features/hosts";
import { fellowApi, fellowQueryKeys } from "@/shared/api/fellow-api";
import { ProblemDetailsError } from "@/shared/api/http";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_PLACEHOLDER,
  validateNewPassword,
} from "@/shared/lib/password-policy";
import { isDesktopRuntime } from "@/shared/platform/runtime";
import { FellowEntryBrandMark, EntryStageShell } from "@/shared/ui/entry-stage-shell";

export const Route = createFileRoute("/setup")({
  validateSearch: (search: Record<string, unknown>): { preview?: string } => ({
    preview: String(search.preview ?? "") === "1" ? "1" : undefined,
  }),
  beforeLoad: async ({ search }) => {
    if (search.preview === "1") {
      return;
    }
    if (isDesktopRuntime() && !hasUsableActiveHost()) {
      throw redirect({ to: "/connect" });
    }
    let alreadyInitialized = false;
    try {
      const status = await fellowApi.auth.setupStatus();
      alreadyInitialized = !status.needsSetup;
    } catch {
      // 서버 일시 오류 시 초기 설정 화면을 유지합니다.
    }
    if (alreadyInitialized) {
      throw redirect({ to: "/login" });
    }
  },
  component: InitialSetupPage,
});

/**
 * Day-0 초기 워크스페이스 설정 (/setup, Stitch V2 1 / 1-M).
 * 계정이 0명일 때 최초 소유자 계정 생성 + 워크스페이스 이름 저장 후 세션 쿠키를 발급합니다.
 */
function InitialSetupPage() {
  const { preview } = Route.useSearch();
  const isPreview = preview === "1";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const branding = useWorkspaceBranding();

  const [orgName, setOrgName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    orgName?: string;
    ownerName?: string;
    email?: string;
    password?: string;
  }>({});
  const [submitting, setSubmitting] = useState(false);
  const orgNameRef = useRef<HTMLInputElement>(null);
  const ownerNameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const activeHostProfile = isDesktopRuntime() ? getActiveHostProfile() : null;
  const hostLabel = activeHostProfile
    ? (() => {
        try {
          return new URL(activeHostProfile.serverUrl).host;
        } catch {
          return activeHostProfile.serverUrl;
        }
      })()
    : typeof window !== "undefined"
      ? window.location.host || "fellow.local"
      : "fellow.local";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    const nextErrors: {
      orgName?: string;
      ownerName?: string;
      email?: string;
      password?: string;
    } = {};
    if (!orgName.trim()) nextErrors.orgName = "워크스페이스 이름을 입력해 주세요.";
    if (!ownerName.trim()) nextErrors.ownerName = "이름을 입력해 주세요.";
    if (!email.trim()) {
      nextErrors.email = "이메일을 입력해 주세요.";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = "올바른 이메일 형식이 아니에요.";
    }
    const passwordError = validateNewPassword(password);
    if (passwordError) nextErrors.password = passwordError;

    if (nextErrors.orgName || nextErrors.ownerName || nextErrors.email || nextErrors.password) {
      setFieldErrors(nextErrors);
      if (nextErrors.orgName) orgNameRef.current?.focus();
      else if (nextErrors.ownerName) ownerNameRef.current?.focus();
      else if (nextErrors.email) emailRef.current?.focus();
      else passwordRef.current?.focus();
      return;
    }
    setFieldErrors({});
    const resolvedOrg = orgName.trim() || branding.name;

    if (isPreview) {
      await navigate({ to: "/" });
      return;
    }

    setSubmitting(true);
    try {
      const user = await fellowApi.auth.setup({
        displayName: ownerName.trim(),
        email: email.trim(),
        password,
      });
      if (isDesktopRuntime() && user.accessToken) {
        await saveActiveHostSession({
          accessToken: user.accessToken,
          expiresAt: user.expiresAt ?? null,
        });
      }
      queryClient.setQueryData(fellowQueryKeys.me, user);

      try {
        const updatedBranding = await fellowApi.branding.update({
          name: resolvedOrg,
          tagline: "팀의 대화와 사내 앱이 모이는 공간",
        });
        queryClient.setQueryData(fellowQueryKeys.branding, updatedBranding);
      } catch {
        // 브랜딩 저장 실패가 최초 로그인 완료를 막지 않도록 합니다.
      }

      toast.show({
        title: `${resolvedOrg} 워크스페이스를 만들었어요`,
        color: "success",
      });
      await navigate({ to: "/" });
    } catch (err) {
      setErrorMessage(
        err instanceof ProblemDetailsError
          ? err.message
          : "초기 설정에 실패했어요. 서버 연결을 확인해 주세요.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <EntryStageShell
      ariaLabel="초기 설정"
      mobileBannerHeight={152}
      mobileOverlapClass="-mt-5"
      footer={
        <>
          <div className="flex items-center gap-2">
            <FellowEntryBrandMark useWorkspaceLogo={false} />
            <span className="text-[13px] font-medium text-normal">Fellow</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[12px] text-quiet">{hostLabel}</span>
            {isDesktopRuntime() ? (
              <Link
                to="/connect"
                className="text-[12px] text-quiet hover:text-normal underline-offset-2 hover:underline"
              >
                변경
              </Link>
            ) : null}
          </div>
        </>
      }
    >
      <header className="flex flex-col gap-1.5">
        <h1 className="text-[24px] leading-[32px] md:text-[26px] md:leading-[34px] font-semibold tracking-[-0.025em] text-normal break-keep text-balance">
          새 워크스페이스를
          <br />
          시작해 볼까요
        </h1>
      </header>

      <form noValidate className="flex flex-col gap-3.5 md:gap-4" onSubmit={(e) => void handleSubmit(e)}>
        {errorMessage ? (
          <Callout color="danger" size="s" role="alert">
            <p>{errorMessage}</p>
          </Callout>
        ) : null}

        <Field label="워크스페이스 이름" required invalid={Boolean(fieldErrors.orgName)} error={fieldErrors.orgName}>
          <TextField
            ref={orgNameRef}
            type="text"
            size="l"
            placeholder="예: 해키스튜디오"
            value={orgName}
            invalid={Boolean(fieldErrors.orgName)}
            onChange={(e) => {
              setOrgName(e.target.value);
              if (fieldErrors.orgName) setFieldErrors((prev) => ({ ...prev, orgName: undefined }));
            }}
          />
        </Field>

        <Field label="이름" required invalid={Boolean(fieldErrors.ownerName)} error={fieldErrors.ownerName}>
          <TextField
            ref={ownerNameRef}
            type="text"
            size="l"
            placeholder="예: 김도윤"
            value={ownerName}
            invalid={Boolean(fieldErrors.ownerName)}
            onChange={(e) => {
              setOwnerName(e.target.value);
              if (fieldErrors.ownerName) setFieldErrors((prev) => ({ ...prev, ownerName: undefined }));
            }}
          />
        </Field>

        <Field label="이메일" required invalid={Boolean(fieldErrors.email)} error={fieldErrors.email}>
          <TextField
            ref={emailRef}
            type="email"
            inputMode="email"
            autoComplete="email"
            size="l"
            placeholder="name@company.com"
            value={email}
            invalid={Boolean(fieldErrors.email)}
            onChange={(e) => {
              setEmail(e.target.value);
              if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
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

        <div className="pt-1.5 md:pt-1">
          <Button
            type="submit"
            variant="accent"
            color="brand"
            size="l"
            disabled={submitting}
            className="w-full"
          >
            {submitting ? "시작하는 중..." : "시작하기"}
          </Button>
        </div>
      </form>
    </EntryStageShell>
  );
}
