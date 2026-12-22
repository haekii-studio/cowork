import { useState, useSyncExternalStore, type FormEvent } from "react";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Badge, Button, Callout, TextField, useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/app/providers/branding-sync";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import type {
  DeviceType,
  LoginDeviceLimitChallengeView,
  LoginMfaChallengeView,
  LoginResponseView,
  UserView,
} from "@/shared/api/types";
import { formatRelativeDate } from "@/shared/lib/format-date";
import { BrandMark } from "@/shared/ui/brand-mark";
import { DitherArtwork } from "@/shared/ui/dither-artwork";
import { Icon, type IconName } from "@/shared/ui/icon";

const MOBILE_QUERY = "(max-width: 767px)";

function subscribeMobileViewport(listener: () => void): () => void {
  const mql = window.matchMedia(MOBILE_QUERY);
  mql.addEventListener("change", listener);
  return () => mql.removeEventListener("change", listener);
}

function getMobileViewportSnapshot(): boolean {
  return window.matchMedia(MOBILE_QUERY).matches;
}

function deviceTypeIcon(type: DeviceType): IconName {
  if (type === "mobile") return "smartphone";
  if (type === "tablet") return "tablet";
  return "monitor";
}

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): { mfa?: string; preview?: string } => ({
    mfa: String(search.mfa ?? "") === "1" ? "1" : undefined,
    preview: String(search.preview ?? "") === "1" ? "1" : undefined,
  }),
  beforeLoad: async ({ context, search }) => {
    if (search.preview === "1") {
      return;
    }
    try {
      const status = await denApi.auth.setupStatus();
      if (status.needsSetup) {
        throw redirect({ to: "/setup" });
      }
    } catch (err) {
      if (err && typeof err === "object" && "to" in err) {
        throw err;
      }
    }
    const existingState = context.queryClient.getQueryState(denQueryKeys.me);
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
      throw redirect({ to: "/admin/bots" });
    }
  },
  component: LoginPage,
});

function LoginPage() {
  const { mfa: previewMfa } = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const branding = useWorkspaceBranding();
  const isMobile = useSyncExternalStore(
    subscribeMobileViewport,
    getMobileViewportSnapshot,
    () => false,
  );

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

  const finishLogin = async (user: UserView) => {
    queryClient.setQueryData(denQueryKeys.me, user);
    toast.show({
      title: `${user.displayName}님, 반가워요`,
      color: "success",
    });
    await navigate({ to: "/admin/bots" });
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
          `${result.email}로 6자리 2단계 인증 코드를 보냈습니다. 5분 안에 입력해 주세요.`,
        );
      }
      return;
    }
    if ("deviceLimitExceeded" in result && result.deviceLimitExceeded) {
      setMfaChallenge(null);
      setDeviceChallenge(result);
      // 가장 오래 활동이 없었던 기기를 기본 선택으로 제안합니다.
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
      const result = await denApi.auth.login(email, password);
      await handleLoginOutcome(result);
    } catch (err) {
      setErrorMessage(
        err instanceof ProblemDetailsError
          ? err.message
          : "로그인에 실패했습니다. 서버 연결을 확인하세요.",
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
      const result = await denApi.auth.verifyMfa(mfaChallenge.mfaToken, mfaCode.trim());
      await handleLoginOutcome(result);
    } catch (err) {
      setErrorMessage(
        err instanceof ProblemDetailsError
          ? err.message
          : "2단계 인증 코드가 올바르지 않거나 만료되었습니다.",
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
      const user = await denApi.auth.resolveDeviceLimit(
        deviceChallenge.challengeToken,
        selectedRevokeId,
      );
      await finishLogin(user);
    } catch (err) {
      setErrorMessage(
        err instanceof ProblemDetailsError
          ? err.message
          : "기기 해제 및 로그인 처리에 실패했습니다.",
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
      const res = await denApi.auth.resendMfa(mfaChallenge.mfaToken);
      setMfaNotice(
        res.devCode
          ? `새 인증 코드가 발급되었습니다: ${res.devCode}`
          : `${mfaChallenge.email}로 새 6자리 인증 코드를 다시 보냈습니다.`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof ProblemDetailsError ? err.message : "인증 코드 재발송에 실패했습니다.",
      );
    } finally {
      setResending(false);
    }
  };

  return (
    <main className="den-login-wrap">
      <div className="den-login-backdrop" aria-hidden="true" />
      <div className="den-login-scrim" aria-hidden="true" />

      <section
        className="den-login-stage"
        data-mode={deviceChallenge ? "device-limit" : mfaChallenge ? "mfa" : "password"}
        aria-label={`${branding.name} 로그인`}
      >
        <div className="den-login-art-pane" aria-hidden="true">
          <DitherArtwork
            src="/brand/login-art.webp"
            dominantColor="#3f86c6"
            pixelSize={2}
            focalX={0.5}
            focalY={isMobile ? 0.94 : 0.62}
            fadeBottom={isMobile}
            className="den-login-art-dither"
          />
        </div>

        <div className="den-login-form-pane">
          <div className={deviceChallenge ? "den-stack-m" : "den-stack-l"}>
            <header className="den-login-header">
              <p className="den-login-eyebrow">
                {deviceChallenge
                  ? `기기 한도 도달 · ${deviceChallenge.activeSessions.length}/${deviceChallenge.maxDevices}대 사용 중`
                  : mfaChallenge
                    ? "2단계 이메일 인증"
                    : `${branding.name} 로그인`}
              </p>
              <h1
                className={
                  deviceChallenge ? "den-login-headline den-login-headline-compact" : "den-login-headline"
                }
              >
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
                <p className="den-login-sub-note">
                  최대 {deviceChallenge.maxDevices}대 동시 로그인 · 현재 접속:{" "}
                  <strong>{deviceChallenge.currentDevice.deviceName}</strong>
                </p>
              ) : !mfaChallenge ? (
                <p className="den-login-sub-note">팀원들이 기다리고 있어요</p>
              ) : null}
            </header>

            {deviceChallenge ? (
              <form className="den-login-form" onSubmit={(e) => void handleResolveDeviceLimit(e)}>
                {errorMessage ? (
                  <Callout color="danger" size="s" role="alert">
                    <p>{errorMessage}</p>
                  </Callout>
                ) : null}

                <div
                  className="den-device-pick-list"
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
                        className="den-device-pick-row"
                        data-selected={selected ? "" : undefined}
                        onClick={() => setSelectedRevokeId(sess.id)}
                      >
                        <span className="den-device-pick-icon" aria-hidden="true">
                          <Icon name={deviceTypeIcon(sess.deviceType)} variant="duotone" size={16} />
                        </span>
                        <span className="den-device-pick-meta">
                          <span className="den-device-pick-name">{sess.deviceName}</span>
                          <span className="den-device-pick-sub">
                            {sess.ipAddress ? `${sess.ipAddress} · ` : ""}
                            {formatRelativeDate(sess.lastSeenAt)}
                          </span>
                        </span>
                        <Badge color={selected ? "danger" : "neutral"} variant="outlined" size="xs">
                          {selected ? "해제" : "유지"}
                        </Badge>
                      </button>
                    );
                  })}
                </div>

                <Button
                  type="submit"
                  color="brand"
                  variant="accent"
                  size="m"
                  disabled={!selectedRevokeId}
                  loading={submitting}
                  className="den-login-submit"
                >
                  선택한 기기 해제하고 로그인
                </Button>

                <Button
                  type="button"
                  variant="plain"
                  size="xs"
                  start={<Icon name="arrow-left" size={14} />}
                  onClick={() => {
                    setDeviceChallenge(null);
                    setSelectedRevokeId("");
                    setErrorMessage(null);
                  }}
                >
                  로그인 화면으로 돌아가기
                </Button>
              </form>
            ) : mfaChallenge ? (
              <form className="den-login-form" onSubmit={(e) => void handleVerifyMfa(e)}>
                {errorMessage ? (
                  <Callout color="danger" size="s" role="alert">
                    <p>{errorMessage}</p>
                  </Callout>
                ) : null}

                <Callout color="brand" size="s">
                  <p>
                    {mfaNotice ??
                      `${mfaChallenge.email}로 6자리 2단계 인증 코드를 보냈습니다. 5분 안에 입력해 주세요.`}
                  </p>
                </Callout>

                <TextField
                  type="text"
                  inputMode="numeric"
                  variant="filled"
                  size="m"
                  aria-label="6자리 이메일 인증 코드"
                  autoComplete="one-time-code"
                  placeholder="6자리 숫자 코드 (예: 482910)"
                  maxLength={6}
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  required
                />

                <Button
                  type="submit"
                  color="brand"
                  variant="accent"
                  size="m"
                  loading={submitting}
                  className="den-login-submit"
                >
                  인증하고 로그인
                </Button>

                <div className="den-row-between">
                  <Button
                    type="button"
                    variant="plain"
                    size="xs"
                    start={<Icon name="arrow-left" size={14} />}
                    onClick={() => {
                      setMfaChallenge(null);
                      setMfaCode("");
                      setMfaNotice(null);
                      setErrorMessage(null);
                    }}
                  >
                    비밀번호 입력으로 돌아가기
                  </Button>
                  <Button
                    type="button"
                    variant="plain"
                    size="xs"
                    loading={resending}
                    onClick={() => void handleResendMfa()}
                  >
                    코드 다시 보내기
                  </Button>
                </div>
              </form>
            ) : (
              <form className="den-login-form" onSubmit={(e) => void handlePasswordSubmit(e)}>
                {errorMessage ? (
                  <Callout color="danger" size="s" role="alert">
                    <p>{errorMessage}</p>
                  </Callout>
                ) : null}

                <TextField
                  type="email"
                  variant="filled"
                  size="m"
                  aria-label="이메일"
                  autoComplete="email"
                  placeholder="이메일 입력 (name@company.com)"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />

                <TextField
                  type="password"
                  variant="filled"
                  size="m"
                  aria-label="비밀번호"
                  autoComplete="current-password"
                  placeholder="비밀번호 입력"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />

                <Button
                  type="submit"
                  color="brand"
                  variant="accent"
                  size="m"
                  loading={submitting}
                  className="den-login-submit"
                >
                  계속하기
                </Button>

                <p className="den-login-help">
                  계정 초대나 비밀번호 재설정은 관리자에게 문의해 주세요.
                </p>
              </form>
            )}
          </div>

          <footer className="den-login-brand-foot">
            <BrandMark branding={branding} size="m" />
            <div>
              <div className="den-login-brand-name">{branding.name}</div>
              {branding.tagline ? (
                <div className="den-login-brand-tagline">{branding.tagline}</div>
              ) : null}
            </div>
          </footer>
        </div>
      </section>
    </main>
  );
}
