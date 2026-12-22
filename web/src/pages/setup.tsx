import { useState, useSyncExternalStore, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Button, Field, TextField, useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/app/providers/branding-sync";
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
  component: InitialSetupPage,
});

/**
 * Day-0 초기 워크스페이스 설정 (1/2).
 * 로그인·초대 수락과 동일한 디더 아트워크 플로팅 무대를 공유합니다.
 */
function InitialSetupPage() {
  const navigate = useNavigate();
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

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const resolvedOrg = orgName.trim() || branding.name;
    toast.show({
      title: `${resolvedOrg} 초기 정보를 준비했어요`,
      color: "success",
    });
    void navigate({
      to: "/onboarding",
      search: { org: resolvedOrg },
    });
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

            <form className="den-login-form" onSubmit={handleSubmit}>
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
