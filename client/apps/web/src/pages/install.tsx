import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Badge, Button, Callout, useToast } from "@haekii-studio/ui-react";
import { useWorkspaceBranding } from "@/shared/model/branding-sync";
import {
  triggerNativeInstallPrompt,
  usePwaInstallState,
  type PwaInstallEnvironment,
} from "@/shared/platform/pwa-install-store";
import { CoworkEntryBrandMark, EntryStageShell } from "@/shared/ui/entry-stage-shell";
import { Icon } from "@/shared/ui/icon";

export const Route = createFileRoute("/install")({
  component: InstallAppPage,
});

function getEnvironmentBadge(env: PwaInstallEnvironment): {
  label: string;
  color: "success" | "brand" | "warning" | "neutral";
} {
  switch (env) {
    case "standalone":
      return { label: "설치 완료", color: "success" };
    case "prompt_ready":
      return { label: "바로 설치 가능", color: "brand" };
    case "ios_safari":
      return { label: "iPhone · iPad 안내", color: "brand" };
    case "in_app_browser":
      return { label: "외부 브라우저 필요", color: "warning" };
    case "unsupported":
      return { label: "브라우저 설치 안내", color: "neutral" };
  }
}

/**
 * 로그인 없이 공유·접근 가능한 PWA 전용 설치 안내 페이지 (/install, ADR-0022).
 * 접속 환경을 4분류해 원클릭 설치, iOS 2단계 가이드, 인앱 브라우저 탈출 안내를 분기 표시합니다.
 */
function InstallAppPage() {
  const branding = useWorkspaceBranding();
  const installState = usePwaInstallState();
  const toast = useToast();
  const [installing, setInstalling] = useState(false);

  const badge = getEnvironmentBadge(installState.environment);

  const handleNativeInstall = async () => {
    setInstalling(true);
    try {
      const outcome = await triggerNativeInstallPrompt();
      if (outcome === "accepted") {
        toast.show({
          title: `${branding.name} 앱을 설치했어요`,
          description: "이제 홈 화면이나 앱 목록에서 바로 열 수 있어요.",
          color: "success",
        });
      } else if (outcome === "unavailable") {
        toast.show({
          title: "브라우저 메뉴에서 설치해 주세요",
          description: "주소창 오른쪽 설치 아이콘 또는 브라우저 메뉴를 이용해 주세요.",
          color: "neutral",
        });
      }
    } finally {
      setInstalling(false);
    }
  };

  const handleCopyInstallUrl = async () => {
    const url = typeof window !== "undefined" ? window.location.href : "";
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.show({ title: "설치 페이지 주소를 복사했어요", color: "success" });
    } catch {
      toast.show({
        title: "주소를 복사하지 못했어요",
        description: "주소창의 URL을 직접 복사해 주세요.",
        color: "warning",
      });
    }
  };

  const footer = (
    <>
      <span className="inline-flex items-center gap-2 min-w-0">
        <CoworkEntryBrandMark branding={branding} size={20} />
        <span className="text-[13px] font-medium text-normal truncate">{branding.name}</span>
      </span>
      <span className="inline-flex items-center gap-3 text-[12.5px] text-quiet shrink-0">
        <Link to="/login" className="hover:text-normal transition-colors">
          로그인
        </Link>
        <Link to="/" className="hover:text-normal transition-colors">
          홈으로
        </Link>
      </span>
    </>
  );

  return (
    <EntryStageShell
      ariaLabel={`${branding.name} 앱 설치 안내`}
      mobileBannerHeight={152}
      centerContent
      footer={footer}
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge color={badge.color} size="s" variant="filled-outlined">
            {badge.label}
          </Badge>
        </div>
        <h1 className="text-[22px] md:text-[24px] leading-tight font-semibold tracking-[-0.02em] text-normal m-0">
          {branding.name} 앱으로 설치
        </h1>
        <p className="text-[13.5px] leading-5 text-quiet m-0 break-keep">
          홈 화면에 추가하면 주소창 없이 더 넓고 빠르게 쓰고, 새 메시지 푸시 알림도 받을 수 있어요.
        </p>
      </div>

      {installState.environment === "standalone" ? (
        <div className="flex flex-col gap-4">
          <Callout color="success" icon={<Icon name="check-circle" variant="duotone" size={18} />}>
            <span className="text-[13px] text-normal">
              이미 설치된 앱으로 실행 중이에요. 바로 워크스페이스를 이용하세요.
            </span>
          </Callout>
          <Button
            color="brand"
            variant="accent"
            size="l"
            render={<Link to="/" />}
            className="w-full"
          >
            워크스페이스로 이동
          </Button>
        </div>
      ) : null}

      {installState.environment === "in_app_browser" ? (
        <div className="flex flex-col gap-4">
          <Callout color="warning" icon={<Icon name="warning" variant="duotone" size={18} />}>
            <span className="text-[13px] text-normal break-keep">
              {installState.inAppBrowserName ?? "인앱"} 브라우저에서는 앱 설치가 제한돼요. 외부 브라우저로 열어 진행해 주세요.
            </span>
          </Callout>

          <ol className="flex flex-col gap-2.5 m-0 p-0 list-none">
            <li className="rounded-field border border-surface bg-surface-lowered px-3.5 py-3 flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-brand text-brand-on-loud text-[12px] font-semibold inline-flex items-center justify-center shrink-0">
                1
              </span>
              <span className="text-[13px] leading-5 text-normal break-keep">
                화면 메뉴에서 <strong>Chrome</strong> 또는 <strong>Safari로 열기</strong>를 선택해 주세요.
              </span>
            </li>
            <li className="rounded-field border border-surface bg-surface-lowered px-3.5 py-3 flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-brand text-brand-on-loud text-[12px] font-semibold inline-flex items-center justify-center shrink-0">
                2
              </span>
              <span className="text-[13px] leading-5 text-normal break-keep">
                열린 브라우저에서 이 페이지를 다시 열고 설치 안내를 따라해 주세요.
              </span>
            </li>
          </ol>

          <Button
            color="brand"
            variant="accent"
            size="l"
            className="w-full"
            start={<Icon name="copy" size={16} />}
            onClick={() => void handleCopyInstallUrl()}
          >
            설치 주소 복사
          </Button>
        </div>
      ) : null}

      {installState.environment === "prompt_ready" ? (
        <div className="flex flex-col gap-4">
          <div className="rounded-field border border-surface bg-surface-lowered px-4 py-3.5 flex flex-col gap-2">
            <div className="flex items-center gap-2 text-[13px] text-normal">
              <Icon name="smartphone" variant="duotone" size={16} className="text-quiet shrink-0" />
              <span>홈 화면 · 작업표시줄에서 한 번에 실행</span>
            </div>
            <div className="flex items-center gap-2 text-[13px] text-normal">
              <Icon name="bell" variant="duotone" size={16} className="text-quiet shrink-0" />
              <span>멘션 · DM · 승인 요청 실시간 푸시 알림</span>
            </div>
          </div>

          <Button
            color="brand"
            variant="accent"
            size="l"
            loading={installing}
            className="w-full"
            start={<Icon name="download" size={17} />}
            onClick={() => void handleNativeInstall()}
          >
            앱 바로 설치하기
          </Button>
        </div>
      ) : null}

      {installState.environment === "ios_safari" ? (
        <div className="flex flex-col gap-4">
          <ol className="flex flex-col gap-2.5 m-0 p-0 list-none">
            <li className="rounded-field border border-surface bg-surface-lowered px-3.5 py-3 flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-brand text-brand-on-loud text-[12px] font-semibold inline-flex items-center justify-center shrink-0">
                1
              </span>
              <span className="text-[13px] leading-5 text-normal break-keep flex items-center flex-wrap gap-1">
                <span>Safari 하단(또는 상단)</span>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-selector border border-surface bg-surface text-[12px] font-medium">
                  <Icon name="external-link" size={13} />
                  공유
                </span>
                <span>버튼을 눌러요.</span>
              </span>
            </li>
            <li className="rounded-field border border-surface bg-surface-lowered px-3.5 py-3 flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-brand text-brand-on-loud text-[12px] font-semibold inline-flex items-center justify-center shrink-0">
                2
              </span>
              <span className="text-[13px] leading-5 text-normal break-keep">
                메뉴에서 <strong>&lsquo;홈 화면에 추가&rsquo;</strong>를 고른 뒤 오른쪽 위 <strong>추가</strong>를 눌러요.
              </span>
            </li>
          </ol>

          <Callout color="info" icon={<Icon name="bell" variant="duotone" size={18} />}>
            <span className="text-[12.5px] text-normal break-keep">
              홈 화면에 추가된 아이콘으로 앱을 열면 새 메시지 푸시 알림도 받을 수 있어요.
            </span>
          </Callout>
        </div>
      ) : null}

      {installState.environment === "unsupported" ? (
        <div className="flex flex-col gap-4">
          <Callout color="neutral" icon={<Icon name="info" variant="duotone" size={18} />}>
            <span className="text-[13px] text-normal break-keep">
              주소창 오른쪽의 설치 아이콘이나 브라우저 메뉴에서 <strong>&lsquo;앱 설치&rsquo;</strong> 또는 <strong>&lsquo;홈 화면에 추가&rsquo;</strong>를 선택해 주세요. 최신 Chrome · Edge · Safari 환경에서 가장 잘 동작해요.
            </span>
          </Callout>

          <Button
            variant="outlined"
            size="l"
            className="w-full"
            start={<Icon name="copy" size={16} />}
            onClick={() => void handleCopyInstallUrl()}
          >
            설치 주소 복사
          </Button>
        </div>
      ) : null}
    </EntryStageShell>
  );
}
