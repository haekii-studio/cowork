import { useState, type FormEvent } from "react";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Callout, TextField, useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/shared/model/branding-sync";
import {
  getActiveHostProfile,
  hasUsableActiveHost,
  saveActiveHostSession,
} from "@/features/hosts";
import { coworkApi, coworkQueryKeys } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_PLACEHOLDER,
  validateNewPassword,
} from "@/shared/lib/password-policy";
import { isDesktopRuntime } from "@/shared/platform/runtime";
import { CoworkEntryBrandMark, EntryStageShell } from "@/shared/ui/entry-stage-shell";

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
      const status = await coworkApi.auth.setupStatus();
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
  const [submitting, setSubmitting] = useState(false);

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
      ? window.location.host || "cowork.local"
      : "cowork.local";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    const resolvedOrg = orgName.trim() || branding.name;

    if (isPreview) {
      await navigate({ to: "/" });
      return;
    }

    const passwordError = validateNewPassword(password);
    if (passwordError) {
      setErrorMessage(passwordError);
      return;
    }

    setSubmitting(true);
    try {
      const user = await coworkApi.auth.setup({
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
      queryClient.setQueryData(coworkQueryKeys.me, user);

      try {
        const updatedBranding = await coworkApi.branding.update({
          name: resolvedOrg,
          tagline: "팀의 대화와 사내 앱이 모이는 공간",
        });
        queryClient.setQueryData(coworkQueryKeys.branding, updatedBranding);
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
            <CoworkEntryBrandMark useWorkspaceLogo={false} />
            <span className="text-[13px] font-medium text-normal">Cowork</span>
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

      <form className="flex flex-col gap-3.5 md:gap-4" onSubmit={(e) => void handleSubmit(e)}>
        {errorMessage ? (
          <Callout color="danger" size="s" role="alert">
            <p>{errorMessage}</p>
          </Callout>
        ) : null}

        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-normal">워크스페이스 이름</span>
          <TextField
            type="text"
            className="h-12 md:h-11 px-4 md:px-3.5"
            placeholder="예: 해키스튜디오"
            value={orgName}
            onChange={(e) => setOrgName(e.target.value)}
            required
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-normal">이름</span>
          <TextField
            type="text"
            className="h-12 md:h-11 px-4 md:px-3.5"
            placeholder="예: 김도윤"
            value={ownerName}
            onChange={(e) => setOwnerName(e.target.value)}
            required
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-normal">이메일</span>
          <TextField
            type="email"
            inputMode="email"
            autoComplete="email"
            className="h-12 md:h-11 px-4 md:px-3.5"
            placeholder="name@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-normal">비밀번호</span>
          <TextField
            type="password"
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            autoComplete="new-password"
            className="h-12 md:h-11 px-4 md:px-3.5"
            placeholder={PASSWORD_PLACEHOLDER}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>

        <div className="pt-1.5 md:pt-1">
          <button
            type="submit"
            disabled={submitting}
            className="w-full h-12 md:h-11 px-5 rounded-field bg-brand text-brand-on-loud text-[14px] font-medium inline-flex items-center justify-center transition-opacity hover:opacity-90 disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
          >
            {submitting ? "시작하는 중..." : "시작하기"}
          </button>
        </div>
      </form>
    </EntryStageShell>
  );
}
