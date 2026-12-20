import { useState, useSyncExternalStore, type FormEvent } from "react";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Callout, SegmentedControl, TextField, useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/app/providers/branding-sync";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { BrandMark } from "@/shared/ui/brand-mark";
import { DitherArtwork } from "@/shared/ui/dither-artwork";

const MOBILE_QUERY = "(max-width: 767px)";

function subscribeMobileViewport(listener: () => void): () => void {
  const mql = window.matchMedia(MOBILE_QUERY);
  mql.addEventListener("change", listener);
  return () => mql.removeEventListener("change", listener);
}

function getMobileViewportSnapshot(): boolean {
  return window.matchMedia(MOBILE_QUERY).matches;
}

export const Route = createFileRoute("/login")({
  beforeLoad: async ({ context }) => {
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
      throw redirect({ to: "/assistant" });
    }
  },
  component: LoginPage,
});

function LoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const branding = useWorkspaceBranding();
  const isMobile = useSyncExternalStore(
    subscribeMobileViewport,
    getMobileViewportSnapshot,
    () => false,
  );

  const [loginMode, setLoginMode] = useState<"password" | "otp">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpNotice, setOtpNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const finishLogin = async (user: Awaited<ReturnType<typeof denApi.auth.login>>) => {
    queryClient.setQueryData(denQueryKeys.me, user);
    toast.show({
      title: `${user.displayName}님, 환영합니다.`,
      color: "success",
    });
    await navigate({ to: "/assistant" });
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const user = await denApi.auth.login(email, password);
      await finishLogin(user);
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

  const handleRequestOtp = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setOtpNotice(null);
    setSubmitting(true);
    try {
      const res = await denApi.auth.requestOtp(email);
      setOtpRequested(true);
      if (res.devCode) {
        setOtpNotice(`SMTP 미설정 환경입니다. 발급된 6자리 코드: ${res.devCode}`);
      } else if (res.mailDelivered) {
        setOtpNotice("입력한 이메일로 6자리 인증 코드를 발송했습니다. 5분 안에 입력해 주세요.");
      } else {
        setOtpNotice("인증 코드를 발급했습니다. 이메일을 확인하거나 관리자에게 SMTP 설정을 문의하세요.");
      }
    } catch (err) {
      setErrorMessage(
        err instanceof ProblemDetailsError
          ? err.message
          : "인증 코드 발송에 실패했습니다.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const user = await denApi.auth.verifyOtp(email, otpCode.trim());
      await finishLogin(user);
    } catch (err) {
      setErrorMessage(
        err instanceof ProblemDetailsError
          ? err.message
          : "인증 코드 확인에 실패했습니다.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="den-login-wrap">
      <div className="den-login-backdrop" aria-hidden="true" />
      <div className="den-login-scrim" aria-hidden="true" />

      <section className="den-login-stage" aria-label={`${branding.name} 로그인`}>
        <div className="den-login-art-pane" aria-hidden="true">
          <DitherArtwork
            src="/brand/login-art.webp"
            pixelSize={2}
            focalX={0.5}
            focalY={isMobile ? 0.94 : 0.62}
            fadeBottom={isMobile}
            className="den-login-art-dither"
          />
        </div>

        <div className="den-login-form-pane">
          <div className="den-stack-l">
            <header className="den-login-header">
              <p className="den-login-eyebrow">{branding.name} 로그인</p>
              <h1 className="den-login-headline">
                팀의 지식과 업무 앱이
                <br />
                함께 움직이는 본부
              </h1>
            </header>

            <div className="den-login-form">
              <SegmentedControl
                size="s"
                fit="equal"
                label="로그인 방식 선택"
                value={loginMode}
                onValueChange={(next) => {
                  setLoginMode(next as "password" | "otp");
                  setErrorMessage(null);
                  setOtpNotice(null);
                }}
                options={[
                  { value: "password", label: "비밀번호" },
                  { value: "otp", label: "이메일 코드(OTP)" },
                ]}
              />

              {errorMessage ? (
                <Callout color="danger" size="s" role="alert">
                  <p>{errorMessage}</p>
                </Callout>
              ) : null}

              {otpNotice ? (
                <Callout color="brand" size="s">
                  <p>{otpNotice}</p>
                </Callout>
              ) : null}

              {loginMode === "password" ? (
                <form className="den-login-form" onSubmit={(e) => void handlePasswordSubmit(e)}>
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
                </form>
              ) : !otpRequested ? (
                <form className="den-login-form" onSubmit={(e) => void handleRequestOtp(e)}>
                  <TextField
                    type="email"
                    variant="filled"
                    size="m"
                    aria-label="이메일"
                    autoComplete="email"
                    placeholder="초대·등록된 이메일 (name@company.com)"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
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
                    6자리 코드 받기
                  </Button>
                </form>
              ) : (
                <form className="den-login-form" onSubmit={(e) => void handleVerifyOtp(e)}>
                  <TextField
                    type="email"
                    variant="filled"
                    size="m"
                    aria-label="이메일"
                    value={email}
                    disabled
                  />

                  <TextField
                    type="text"
                    inputMode="numeric"
                    variant="filled"
                    size="m"
                    aria-label="6자리 인증 코드"
                    autoComplete="one-time-code"
                    placeholder="6자리 숫자 코드 입력"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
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
                    코드 확인 및 로그인
                  </Button>

                  <Button
                    type="button"
                    variant="plain"
                    size="s"
                    onClick={() => {
                      setOtpRequested(false);
                      setOtpCode("");
                      setOtpNotice(null);
                    }}
                  >
                    이메일 다시 입력하기
                  </Button>
                </form>
              )}

              <p className="den-login-help">
                처음 참여하시나요? 관리자에게 초대 링크를 받거나 이메일 OTP 로그인을 이용하세요.
              </p>
            </div>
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
