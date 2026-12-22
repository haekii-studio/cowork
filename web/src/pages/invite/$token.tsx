import { useState, useSyncExternalStore, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge, Button, Callout, Field, Spinner, TextField, useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/app/providers/branding-sync";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
import { ProblemDetailsError } from "@/shared/api/http";
import { getRoleLabel } from "@/shared/lib/permissions";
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

export const Route = createFileRoute("/invite/$token")({
  component: InviteAcceptPage,
});

function InviteAcceptPage() {
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const branding = useWorkspaceBranding();
  const isMobile = useSyncExternalStore(
    subscribeMobileViewport,
    getMobileViewportSnapshot,
    () => false,
  );

  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isPreview = token === "preview";

  const inspectQuery = useQuery({
    queryKey: ["invitation", "public", token],
    queryFn: () => denApi.invitations.inspect(token),
    enabled: !isPreview,
    retry: false,
  });

  const inviteData = isPreview
    ? {
        valid: true,
        email: "seoyeon@haekii.org",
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
      await navigate({ to: "/admin/bots" });
      return;
    }
    setSubmitError(null);
    setSubmitting(true);
    try {
      const user = await denApi.invitations.accept(token, {
        displayName: displayName.trim(),
        password,
      });
      queryClient.setQueryData(denQueryKeys.me, user);
      toast.show({
        title: `${user.displayName}님, 워크스페이스에 합류했어요`,
        color: "success",
      });
      await navigate({ to: "/admin/bots" });
    } catch (err) {
      setSubmitError(
        err instanceof ProblemDetailsError
          ? err.message
          : "초대 수락 중 오류가 발생했습니다.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="den-login-wrap">
      <div className="den-login-backdrop" aria-hidden="true" />
      <div className="den-login-scrim" aria-hidden="true" />

      <section className="den-login-stage" aria-label="초대 수락">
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
              <p className="den-login-eyebrow">{branding.name} 초대장</p>
              <h1 className="den-login-headline">
                {branding.name}에
                <br />
                오신 걸 환영해요
              </h1>
            </header>

            {!isPreview && inspectQuery.isLoading ? (
              <div className="den-row" style={{ padding: "24px 0" }}>
                <Spinner label="초대장 확인 중" />
              </div>
            ) : (!isPreview && inspectQuery.isError) || !inviteData || !inviteData.valid ? (
              <div className="den-stack-m">
                <Callout color="danger" size="s" role="alert">
                  <p>
                    {inspectQuery.error instanceof ProblemDetailsError
                      ? inspectQuery.error.message
                      : "만료되었거나 유효하지 않은 초대 링크입니다."}
                  </p>
                </Callout>
                <Button variant="outlined" size="m" render={<Link to="/login" />}>
                  로그인 화면으로 이동
                </Button>
              </div>
            ) : (
              <form className="den-login-form" onSubmit={(e) => void handleSubmit(e)}>
                {submitError ? (
                  <Callout color="danger" size="s" role="alert">
                    <p>{submitError}</p>
                  </Callout>
                ) : null}

                <div className="den-invite-summary">
                  <span className="den-mono">{inviteData.email}</span>
                  <Badge color="brand" variant="filled" size="xs">
                    {inviteData.role === "member"
                      ? "멤버"
                      : getRoleLabel(inviteData.role)}
                  </Badge>
                </div>

                <Field label="이름" required>
                  <TextField
                    variant="filled"
                    size="m"
                    placeholder="예: 이서연"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    required
                  />
                </Field>

                <Field
                  label="비밀번호 설정"
                  description="12자 이상 입력해 주세요."
                  required
                >
                  <TextField
                    type="password"
                    variant="filled"
                    size="m"
                    minLength={12}
                    placeholder="영문·숫자 포함 12자 이상"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </Field>

                <Button
                  type="submit"
                  color="brand"
                  variant="accent"
                  size="m"
                  loading={submitting}
                  className="den-login-submit"
                >
                  계정 만들고 시작하기
                </Button>

                <p className="den-login-help">
                  이미 계정이 있나요?{" "}
                  <Link to="/login" className="coop-inline-link">
                    로그인
                  </Link>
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
