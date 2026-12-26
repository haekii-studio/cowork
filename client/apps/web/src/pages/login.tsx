import { useState, type FormEvent } from "react";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Callout, useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/app/providers/branding-sync";
import {
  getActiveHostProfile,
  hasUsableActiveHost,
  saveActiveHostSession,
} from "@/features/hosts/host-catalog-store";
import { coworkApi, coworkQueryKeys, meQueryOptions } from "@/shared/api/cowork-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  AuthUserWithOptionalTokenView,
  DeviceType,
  LoginDeviceLimitChallengeView,
  LoginMfaChallengeView,
  LoginResponseView,
} from "@/shared/api/types";
import { formatRelativeDate } from "@/shared/lib/format-date";
import { isDesktopRuntime } from "@/shared/platform/runtime";
import { CoworkEntryBrandMark, EntryStageShell } from "@/shared/ui/entry-stage-shell";
import { Icon, type IconName } from "@/shared/ui/icon";

function deviceTypeIcon(type: DeviceType): IconName {
  if (type === "mobile") return "smartphone";
  if (type === "tablet") return "tablet";
  return "monitor";
}

function sanitizeRedirectPath(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return undefined;
  }
  return trimmed;
}

export const Route = createFileRoute("/login")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { mfa?: string; preview?: string; redirect?: string } => ({
    mfa: String(search.mfa ?? "") === "1" ? "1" : undefined,
    preview: String(search.preview ?? "") === "1" ? "1" : undefined,
    redirect: sanitizeRedirectPath(search.redirect),
  }),
  beforeLoad: async ({ context, search }) => {
    if (search.preview === "1") {
      return;
    }
    if (isDesktopRuntime() && !hasUsableActiveHost()) {
      throw redirect({ to: "/connect" });
    }
    let needsSetup = false;
    try {
      const status = await coworkApi.auth.setupStatus();
      needsSetup = status.needsSetup;
    } catch {
      // 서버 일시 오류 시 로그인 화면을 그대로 엽니다.
    }
    if (needsSetup) {
      throw redirect({ to: "/setup" });
    }
    const existingState = context.queryClient.getQueryState(coworkQueryKeys.me);
    if (
      existingState?.status === "error" &&
      Date.now() - existingState.errorUpdatedAt < 5_000
    ) {
      return;
    }
    let authenticated = false;
    try {
      await context.queryClient.ensureQueryData(meQueryOptions());
      authenticated = true;
    } catch {
      // 미인증 상태에서는 로그인 화면을 그대로 표시합니다.
    }
    if (authenticated) {
      if (search.redirect) {
        throw redirect({ href: search.redirect });
      }
      throw redirect({ to: "/messages" });
    }
  },
  component: LoginPage,
});

/**
 * 로그인 화면 (/login, Stitch V2 3 / 3-M).
 * 비밀번호 로그인, 이메일 6자리 MFA 인증, 기기 한도 초과 세션 선택 흐름을 모두 유지합니다.
 */
function LoginPage() {
  const { mfa: previewMfa, redirect: redirectTarget } = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const branding = useWorkspaceBranding();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaChallenge, setMfaChallenge] = useState<LoginMfaChallengeView | null>(() =>
    previewMfa === "1"
      ? {
          mfaRequired: true,
          mfaToken: "preview-mfa-token",
          email: "doyun@example.org",
          delivered: true,
          expiresInSeconds: 300,
        }
      : null,
  );
  const [deviceChallenge, setDeviceChallenge] = useState<LoginDeviceLimitChallengeView | null>(
    null,
  );
  const [selectedRevokeId, setSelectedRevokeId] = useState<string>("");
  const [mfaCode, setMfaCode] = useState("");
  const [mfaNotice, setMfaNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);

  const finishLogin = async (user: AuthUserWithOptionalTokenView) => {
    if (isDesktopRuntime() && user.accessToken) {
      await saveActiveHostSession({
        accessToken: user.accessToken,
        expiresAt: user.expiresAt ?? null,
      });
    }
    queryClient.setQueryData(coworkQueryKeys.me, user);
    toast.show({
      title: `${user.displayName}님, 반가워요`,
      color: "success",
    });
    if (redirectTarget) {
      window.location.assign(redirectTarget);
      return;
    }
    await navigate({ to: "/messages" });
  };

  const handleLoginOutcome = async (result: LoginResponseView) => {
    if ("mfaRequired" in result && result.mfaRequired) {
      setMfaChallenge(result);
      setDeviceChallenge(null);
      setMfaCode("");
      if (result.devCode) {
        setMfaNotice(`개발 환경 2단계 인증 코드: ${result.devCode}`);
      } else {
        setMfaNotice(
          `${result.email}로 6자리 2단계 인증 코드를 보냈어요. 5분 안에 입력해 주세요.`,
        );
      }
      return;
    }
    if ("deviceLimitExceeded" in result && result.deviceLimitExceeded) {
      setMfaChallenge(null);
      setDeviceChallenge(result);
      const oldest = result.activeSessions[result.activeSessions.length - 1];
      setSelectedRevokeId(oldest?.id ?? "");
      return;
    }
    await finishLogin(result);
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setMfaNotice(null);
    setSubmitting(true);
    try {
      const result = await coworkApi.auth.login(email, password);
      await handleLoginOutcome(result);
    } catch (err) {
      setErrorMessage(
        err instanceof ProblemDetailsError
          ? err.message
          : "로그인에 실패했어요. 서버 연결을 확인해 주세요.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyMfa = async (e: FormEvent) => {
    e.preventDefault();
    if (!mfaChallenge) return;
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const result = await coworkApi.auth.verifyMfa(mfaChallenge.mfaToken, mfaCode.trim());
      await handleLoginOutcome(result);
    } catch (err) {
      setErrorMessage(
        err instanceof ProblemDetailsError
          ? err.message
          : "2단계 인증 코드가 올바르지 않거나 만료됐어요.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolveDeviceLimit = async (e: FormEvent) => {
    e.preventDefault();
    if (!deviceChallenge || !selectedRevokeId) return;
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const user = await coworkApi.auth.resolveDeviceLimit(
        deviceChallenge.challengeToken,
        selectedRevokeId,
      );
      await finishLogin(user);
    } catch (err) {
      setErrorMessage(
        err instanceof ProblemDetailsError
          ? err.message
          : "기기 해제 및 로그인 처리에 실패했어요.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendMfa = async () => {
    if (!mfaChallenge) return;
    setErrorMessage(null);
    setResending(true);
    try {
      const res = await coworkApi.auth.resendMfa(mfaChallenge.mfaToken);
      setMfaNotice(
        res.devCode
          ? `새 인증 코드가 발급됐어요: ${res.devCode}`
          : `${mfaChallenge.email}로 새 6자리 인증 코드를 다시 보냈어요.`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof ProblemDetailsError ? err.message : "인증 코드 재발송에 실패했어요.",
      );
    } finally {
      setResending(false);
    }
  };

  return (
    <EntryStageShell
      ariaLabel="로그인"
      tall
      centerContent={!deviceChallenge && !mfaChallenge}
      mobileBannerHeight={256}
      mobileOverlapClass="-mt-6"
      footer={
        <>
          <div className="flex items-center gap-2 shrink-0 min-w-0">
            <CoworkEntryBrandMark branding={branding} />
            <span className="text-[13px] font-medium text-normal truncate">{branding.name}</span>
          </div>
          {isDesktopRuntime() ? (
            <Link
              to="/connect"
              className="text-[12px] text-quiet hover:text-normal underline-offset-2 hover:underline shrink-0"
              title={getActiveHostProfile()?.serverUrl}
            >
              서버 변경
            </Link>
          ) : null}
        </>
      }
    >
      <header className="flex flex-col gap-1.5">
        <h1 className="text-[26px] leading-[34px] font-semibold tracking-[-0.025em] text-normal break-keep text-balance">
          {deviceChallenge ? (
            "해제할 기존 기기 1대를 골라 주세요"
          ) : mfaChallenge ? (
            <>
              이메일로 도착한
              <br />
              6자리 코드를 입력해 주세요
            </>
          ) : (
            "다시 만나서 반가워요"
          )}
        </h1>
        {deviceChallenge ? (
          <p className="text-[14px] leading-5 text-quiet break-keep">
            최대 {deviceChallenge.maxDevices}대 동시 로그인 · 현재 접속:{" "}
            <strong className="font-medium text-normal">
              {deviceChallenge.currentDevice.deviceName}
            </strong>
          </p>
        ) : !mfaChallenge ? (
          <p className="text-[14px] leading-5 text-quiet">팀원들이 기다리고 있어요</p>
        ) : null}
      </header>

      {deviceChallenge ? (
        <form className="flex flex-col gap-4" onSubmit={(e) => void handleResolveDeviceLimit(e)}>
          {errorMessage ? (
            <Callout color="danger" size="s" role="alert">
              <p>{errorMessage}</p>
            </Callout>
          ) : null}

          <div
            className="flex flex-col gap-2"
            role="radiogroup"
            aria-label="해제할 기존 로그인 기기 선택"
          >
            {deviceChallenge.activeSessions.map((sess) => {
              const selected = selectedRevokeId === sess.id;
              return (
                <button
                  key={sess.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setSelectedRevokeId(sess.id)}
                  className={`flex items-center gap-3 px-3.5 py-3 rounded-field text-left border transition-colors ${
                    selected
                      ? "bg-danger-quiet/55 border-danger/40"
                      : "bg-surface-lowered border-transparent hover:bg-neutral-quiet/70"
                  }`}
                >
                  <span className="w-8 h-8 rounded-selector bg-surface flex items-center justify-center text-quiet shrink-0">
                    <Icon name={deviceTypeIcon(sess.deviceType)} variant="duotone" size={16} />
                  </span>
                  <span className="flex flex-col min-w-0 flex-1">
                    <span className="text-[13.5px] font-medium text-normal truncate">
                      {sess.deviceName}
                    </span>
                    <span className="text-[12px] text-quiet truncate">
                      {sess.ipAddress ? `${sess.ipAddress} · ` : ""}
                      {formatRelativeDate(sess.lastSeenAt)}
                    </span>
                  </span>
                  <span
                    className={`text-[11px] font-medium px-2 py-0.5 rounded-selector shrink-0 ${
                      selected
                        ? "bg-danger-quiet text-danger-on-quiet"
                        : "bg-surface text-quiet"
                    }`}
                  >
                    {selected ? "해제" : "유지"}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="submit"
            disabled={!selectedRevokeId || submitting}
            className="w-full h-12 md:h-11 px-5 rounded-field bg-brand text-brand-on-loud text-[14px] font-medium inline-flex items-center justify-center transition-opacity hover:opacity-90 disabled:opacity-55 disabled:cursor-not-allowed"
          >
            {submitting ? "처리 중..." : "선택한 기기 해제하고 로그인"}
          </button>

          <button
            type="button"
            onClick={() => {
              setDeviceChallenge(null);
              setSelectedRevokeId("");
              setErrorMessage(null);
            }}
            className="inline-flex items-center justify-center gap-1 text-[13px] text-quiet hover:text-normal transition-colors"
          >
            <Icon name="arrow-left" size={14} />
            <span>로그인 화면으로 돌아가기</span>
          </button>
        </form>
      ) : mfaChallenge ? (
        <form className="flex flex-col gap-4" onSubmit={(e) => void handleVerifyMfa(e)}>
          {errorMessage ? (
            <Callout color="danger" size="s" role="alert">
              <p>{errorMessage}</p>
            </Callout>
          ) : null}

          <div className="rounded-field bg-surface-lowered px-3.5 py-3 text-[13px] leading-5 text-normal">
            {mfaNotice ??
              `${mfaChallenge.email}로 6자리 2단계 인증 코드를 보냈어요. 5분 안에 입력해 주세요.`}
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="sr-only">6자리 이메일 인증 코드</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="6자리 숫자 코드"
              className="cowork-input h-12 md:h-11 px-4 font-mono tracking-[0.14em]"
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              required
            />
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-12 md:h-11 px-5 rounded-field bg-brand text-brand-on-loud text-[14px] font-medium inline-flex items-center justify-center transition-opacity hover:opacity-90 disabled:opacity-55 disabled:cursor-not-allowed"
          >
            {submitting ? "확인 중..." : "인증하고 로그인"}
          </button>

          <div className="flex items-center justify-between gap-2 text-[12.5px]">
            <button
              type="button"
              onClick={() => {
                setMfaChallenge(null);
                setMfaCode("");
                setMfaNotice(null);
                setErrorMessage(null);
              }}
              className="inline-flex items-center gap-1 text-quiet hover:text-normal transition-colors"
            >
              <Icon name="arrow-left" size={14} />
              <span>비밀번호 입력으로 돌아가기</span>
            </button>
            <button
              type="button"
              disabled={resending}
              onClick={() => void handleResendMfa()}
              className="text-normal font-medium hover:underline disabled:opacity-50"
            >
              {resending ? "발송 중..." : "코드 다시 보내기"}
            </button>
          </div>
        </form>
      ) : (
        <form className="flex flex-col gap-3.5 md:gap-4" onSubmit={(e) => void handlePasswordSubmit(e)}>
          {errorMessage ? (
            <Callout color="danger" size="s" role="alert">
              <p>{errorMessage}</p>
            </Callout>
          ) : null}

          <label className="flex flex-col">
            <span className="sr-only">이메일</span>
            <input
              type="email"
              inputMode="email"
              autoComplete="email"
              aria-label="이메일"
              placeholder="name@company.com"
              className="cowork-input h-12 md:h-11 px-4 md:px-3.5"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>

          <label className="flex flex-col">
            <span className="sr-only">비밀번호</span>
            <input
              type="password"
              autoComplete="current-password"
              aria-label="비밀번호"
              placeholder="비밀번호"
              className="cowork-input h-12 md:h-11 px-4 md:px-3.5"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>

          <div className="flex flex-col gap-3 pt-1.5 md:pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 md:h-11 px-5 rounded-field bg-brand text-brand-on-loud text-[14px] font-medium inline-flex items-center justify-center transition-opacity hover:opacity-90 disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
            >
              {submitting ? "로그인 중..." : "계속하기"}
            </button>

            <p className="text-[12px] text-quiet text-center break-keep">
              계정 문의는 관리자에게 해주세요.
            </p>
          </div>
        </form>
      )}
    </EntryStageShell>
  );
}
