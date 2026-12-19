import { useState, type FormEvent } from "react";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Callout, TextField, useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/app/providers/branding-sync";
import { denApi, denQueryKeys, meQueryOptions } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { BrandMark } from "@/shared/ui/brand-mark";

export const Route = createFileRoute("/login")({
  beforeLoad: async ({ context }) => {
    // 방금 /_app 인증 검사에서 미인증으로 리다이렉트된 직후에는 /auth/me 중복 401 호출을 건너뜁니다.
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

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const user = await denApi.auth.login(email, password);
      queryClient.setQueryData(denQueryKeys.me, user);
      toast.show({
        title: `${user.displayName}님, 환영합니다.`,
        color: "success",
      });
      await navigate({ to: "/assistant" });
    } catch (err) {
      if (err instanceof ProblemDetailsError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage("로그인에 실패했습니다. 서버 연결을 확인하세요.");
      }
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
          <img
            src="/brand/login-art-px.png"
            alt=""
            className="den-login-art-img"
            width={144}
            height={192}
          />
        </div>

        <div className="den-login-form-pane">
          <div className="den-stack-l">
            <header className="den-login-header">
              <p className="den-login-eyebrow">{branding.name} 로그인</p>
              <h1 className="den-login-headline">
                팀의 지식과 에이전트가
                <br />
                함께 움직이는 본부
              </h1>
            </header>

            <form className="den-login-form" onSubmit={(e) => void handleSubmit(e)}>
              {errorMessage ? (
                <Callout color="danger" size="s" role="alert">
                  <p>{errorMessage}</p>
                </Callout>
              ) : null}

              <TextField
                type="email"
                variant="filled"
                size="l"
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
                size="l"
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
                size="l"
                loading={submitting}
                className="den-login-submit"
              >
                계속하기
              </Button>

              <p className="den-login-help">
                계정 발급이나 비밀번호 재설정은 워크스페이스 관리자에게 문의하세요.
              </p>
            </form>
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
