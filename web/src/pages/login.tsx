import { useState, type FormEvent } from "react";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Callout,
  Card,
  Field,
  FieldGroup,
  TextField,
  useToast,
} from "@haekii-studio/ui-react";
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
      throw redirect({ to: "/" });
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
      await navigate({ to: "/" });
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
      <div className="den-login-card">
        <Card
          variant="outlined"
          size="l"
          header={
            <div className="den-row">
              <BrandMark branding={branding} size="l" />
              <div>
                <h1 style={{ margin: 0, fontSize: "var(--hkui-sys-font-size-xl)" }}>
                  {branding.name} 로그인
                </h1>
                {branding.tagline ? <div className="den-muted">{branding.tagline}</div> : null}
              </div>
            </div>
          }
        >
          <form className="den-stack-m" onSubmit={(e) => void handleSubmit(e)}>
            {errorMessage ? (
              <Callout color="danger" size="s" role="alert">
                <p>{errorMessage}</p>
              </Callout>
            ) : null}

            <FieldGroup>
              <Field label="이메일" required>
                <TextField
                  type="email"
                  autoComplete="email"
                  placeholder="name@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </Field>
              <Field label="비밀번호" required>
                <TextField
                  type="password"
                  autoComplete="current-password"
                  placeholder="비밀번호 입력"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </Field>
            </FieldGroup>

            <Button type="submit" color="brand" variant="accent" loading={submitting}>
              로그인
            </Button>

            <p className="den-muted" style={{ margin: 0, textAlign: "center" }}>
              계정 발급이나 비밀번호 재설정은 워크스페이스 관리자에게 문의하세요.
            </p>
          </form>
        </Card>
      </div>
    </main>
  );
}
