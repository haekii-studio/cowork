import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Badge, Button, Divider } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/shared/model/branding-sync";
import { EntryStageShell, FellowEntryBrandMark } from "@/shared/ui/entry-stage-shell";
import { Icon } from "@/shared/ui/icon";

interface CliDoneSearch {
  status: "success" | "error";
  profile?: string;
  message?: string;
}

function asTrimmedString(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : undefined;
}

export const Route = createFileRoute("/oauth/cli-done")({
  validateSearch: (search: Record<string, unknown>): CliDoneSearch => ({
    status: search.status === "error" ? "error" : "success",
    profile: asTrimmedString(search.profile, 64),
    message: asTrimmedString(search.message, 240),
  }),
  component: OAuthCliDonePage,
});

/**
 * CLI OAuth 2.1 콜백 완료·실패 결과 화면 (/oauth/cli-done).
 * 로그인·동의 화면과 동일한 EntryStageShell을 재사용해 브랜드 경험을 일치시킵니다.
 */
function OAuthCliDonePage() {
  const search = Route.useSearch();
  const branding = useWorkspaceBranding();
  const [closeHintVisible, setCloseHintVisible] = useState(false);

  const isSuccess = search.status !== "error";
  const serverOrigin = typeof window !== "undefined" ? window.location.origin : "";
  const profileName = search.profile ?? "default";
  const commandHint = isSuccess ? "fellow whoami" : "fellow login";
  const description = isSuccess
    ? "이제 이 브라우저 탭을 닫고 터미널로 돌아가 작업을 이어갈 수 있어요."
    : (search.message ??
      "인증이 취소되었거나 콜백 검증에 실패했어요. 터미널에서 다시 로그인해 주세요.");

  const handleCloseTab = () => {
    window.close();
    setCloseHintVisible(true);
  };

  return (
    <EntryStageShell
      ariaLabel="Fellow CLI 연결 결과"
      constrained
      mobileBannerHeight={188}
      mobileOverlapClass="-mt-6"
      footer={
        <div className="flex items-center gap-2 shrink-0">
          <FellowEntryBrandMark branding={branding} />
          <span className="text-[13px] font-medium text-normal truncate">{branding.name}</span>
        </div>
      }
    >
      <div className="my-auto flex flex-col gap-5 min-w-0">
        <div className="flex flex-col items-start gap-3">
          <Badge
            color={isSuccess ? "success" : "danger"}
            variant="filled"
            shape="pill"
            size="s"
            start={<Icon name={isSuccess ? "success" : "danger"} variant="duotone" size={14} />}
          >
            {isSuccess ? "연결 완료" : "연결 실패"}
          </Badge>

          <header className="flex flex-col gap-1.5">
            <h1 className="text-[24px] leading-[32px] font-semibold tracking-[-0.025em] text-normal break-keep">
              {isSuccess ? "Fellow CLI 연결을 마쳤어요" : "Fellow CLI 연결에 실패했어요"}
            </h1>
            <p className="text-[14px] leading-5 text-quiet break-keep">{description}</p>
          </header>
        </div>

        <dl className="rounded-field bg-surface-lowered px-4 py-3.5 flex flex-col gap-2.5 min-w-0">
          <div className="flex items-center justify-between gap-3 text-[13px] min-w-0">
            <dt className="text-quiet shrink-0">프로필</dt>
            <dd className="font-medium text-normal truncate">{profileName}</dd>
          </div>
          {serverOrigin ? (
            <>
              <Divider decorative />
              <div className="flex items-center justify-between gap-3 text-[13px] min-w-0">
                <dt className="text-quiet shrink-0">서버</dt>
                <dd className="font-mono text-[12px] text-normal truncate">{serverOrigin}</dd>
              </div>
            </>
          ) : null}
          <Divider decorative />
          <div className="flex items-center justify-between gap-3 text-[13px] min-w-0">
            <dt className="text-quiet shrink-0">확인 명령</dt>
            <dd>
              <code className="rounded-selector bg-surface px-2 py-0.5 font-mono text-[12px] text-normal">
                {commandHint}
              </code>
            </dd>
          </div>
        </dl>

        <div className="flex flex-col gap-2 pt-1">
          <div className="flex items-center gap-2.5">
            <Button variant="filled" size="l" onClick={handleCloseTab} className="flex-1">
              창 닫기
            </Button>
            <Button variant="accent" color="brand" size="l" href="/" className="flex-1">
              워크스페이스 열기
            </Button>
          </div>
          {closeHintVisible ? (
            <p className="text-[12px] text-quiet text-center break-keep">
              브라우저 보안 정책으로 자동 닫기가 제한되면 탭을 직접 닫아 주세요.
            </p>
          ) : null}
        </div>
      </div>
    </EntryStageShell>
  );
}
