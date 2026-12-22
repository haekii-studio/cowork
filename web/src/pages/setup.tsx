import { useState, useSyncExternalStore, type FormEvent } from "react";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Callout, Field, TextField, useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/app/providers/branding-sync";
import { denApi, denQueryKeys } from "@/shared/api/den-api";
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

export const Route = createFileRoute("/setup")({
  validateSearch: (search: Record<string, unknown>): { preview?: string } => ({
    preview: String(search.preview ?? "") === "1" ? "1" : undefined,
  }),
  beforeLoad: async ({ search }) => {
    if (search.preview === "1") {
      return;
    }
    let alreadyInitialized = false;
    try {
      const status = await denApi.auth.setupStatus();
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
 * Day-0 초기 워크스페이스 설정 (1/2).
 * 계정이 0명일 때 최초 소유자 계정 생성 + 워크스페이스 이름 저장 후 세션 쿠키를 발급합니다.
 */
function InitialSetupPage() {
  const { preview } = Route.useSearch();
  const isPreview = preview === "1";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const branding = useWorkspaceBranding();
  const isMobile = useSyncExternalStore(
    subscribeMobileViewport,
    getMobileViewportSnapshot,
    () => false,
  );

  const [orgName, setOrgName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    const resolvedOrg = orgName.trim() || branding.name;

    if (isPreview) {
      await navigate({ to: "/onboarding", search: { org: resolvedOrg } });
      return;
    }

    setSubmitting(true);
    try {
      const user = await denApi.auth.setup({
        displayName: ownerName.trim(),
        email: email.trim(),
        password,
      });
      queryClient.setQueryData(denQueryKeys.me, user);

      try {
        const updatedBranding = await denApi.branding.update({
          name: resolvedOrg,
          tagline: "팀의 대화와 사내 앱이 모이는 공간",
        });
        queryClient.setQueryData(denQueryKeys.branding, updatedBranding);
      } catch {
        // 브랜딩 저장 실패가 최초 로그인 완료를 막지 않도록 합니다.
      }

      toast.show({
        title: `${resolvedOrg} 워크스페이스를 만들었어요`,
        color: "success",
      });
      await navigate({
        to: "/onboarding",
        search: { org: resolvedOrg },
      });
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
    <main className="den-login-wrap">
      <div className="den-login-backdrop" aria-hidden="true" />
      <div className="den-login-scrim" aria-hidden="true" />

      <section className="den-login-stage" aria-label="초기 워크스페이스 설정">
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
          <div className="den-stack-l">
            <header className="den-login-header">
              <p className="den-login-eyebrow">초기 설정 · 1 / 2</p>
              <h1 className="den-login-headline">
                새 워크스페이스를
                <br />
                시작해 볼까요
              </h1>
            </header>

            <form className="den-login-form" onSubmit={(e) => void handleSubmit(e)}>
              {errorMessage ? (
                <Callout color="danger" size="s" role="alert">
                  <p>{errorMessage}</p>
                </Callout>
              ) : null}

              <Field label="조직 이름" required>
                <TextField
                  variant="filled"
                  size="m"
                  placeholder="예: 해키스튜디오"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  required
                />
              </Field>

              <Field label="이름" required>
                <TextField
                  variant="filled"
                  size="m"
                  placeholder="예: 김도윤"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  required
                />
              </Field>

              <Field label="이메일" required>
                <TextField
                  type="email"
                  variant="filled"
                  size="m"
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
                  variant="filled"
                  size="m"
                  minLength={12}
                  autoComplete="new-password"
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
                다음
              </Button>

              <p className="den-login-help">
                나머지 설정은 나중에 언제든 바꿀 수 있어요.
              </p>
            </form>
          </div>

          <footer className="den-login-brand-foot">
            <BrandMark branding={branding} size="m" />
            <div>
              <div className="den-login-brand-name">Co-op</div>
              <div className="den-login-brand-tagline">
                {typeof window !== "undefined" ? window.location.host : "coop.local"}
              </div>
            </div>
          </footer>
        </div>
      </section>
    </main>
  );
}
