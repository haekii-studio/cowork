import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Badge,
  Button,
  Callout,
  Tabs,
  TabsList,
  TabsTab,
  useToast,
} from "@haekii-studio/ui-react";
import { PwaInstallAnimator, type InstallGuideScenario } from "@/features/pwa";
import { useWorkspaceBranding } from "@/shared/model/branding-sync";
import {
  buildAndroidChromeIntentUrl,
  triggerNativeInstallPrompt,
  usePwaInstallState,
  type PwaInstallState,
} from "@/shared/platform/pwa-install-store";
import { CoworkEntryBrandMark, EntryStageShell } from "@/shared/ui/entry-stage-shell";
import { Icon } from "@/shared/ui/icon";

export const Route = createFileRoute("/install")({
  component: InstallAppPage,
});

type InstallTabKey = "ios" | "installed" | "android" | "inapp" | "desktop";

const INSTALL_TAB_ITEMS: ReadonlyArray<{ value: InstallTabKey; label: string }> = [
  { value: "ios", label: "iPhone · Safari" },
  { value: "installed", label: "이미 설치됨" },
  { value: "android", label: "Android" },
  { value: "inapp", label: "인앱 브라우저" },
  { value: "desktop", label: "PC" },
];

function resolveInitialTab(installState: PwaInstallState): InstallTabKey {
  if (typeof window !== "undefined") {
    const param = new URLSearchParams(window.location.search).get("device");
    if (
      param === "ios" ||
      param === "installed" ||
      param === "android" ||
      param === "inapp" ||
      param === "desktop"
    ) {
      return param;
    }
  }
  switch (installState.environment) {
    case "installed_in_browser":
      return "installed";
    case "in_app_browser":
      return "inapp";
    case "ios_safari":
      return "ios";
    case "prompt_ready":
    case "manual_guide":
      return installState.deviceKind === "desktop" ? "desktop" : "android";
    case "standalone":
      return "ios";
  }
}

function getTabBadge(
  tab: InstallTabKey,
  installState: PwaInstallState,
): {
  label: string;
  color: "success" | "brand" | "warning" | "neutral";
} {
  if (installState.environment === "standalone" && tab !== "installed") {
    return { label: "앱 실행 중", color: "success" };
  }
  switch (tab) {
    case "ios":
      return { label: "iPhone · iPad 안내", color: "brand" };
    case "installed":
      return { label: "이 기기에 설치됨", color: "success" };
    case "android":
      return installState.canNativePrompt
        ? { label: "바로 설치 가능", color: "brand" }
        : { label: "브라우저 메뉴 설치", color: "neutral" };
    case "inapp":
      return { label: "외부 브라우저 필요", color: "warning" };
    case "desktop":
      return installState.canNativePrompt
        ? { label: "바로 설치 가능", color: "brand" }
        : { label: "데스크톱 설치 안내", color: "neutral" };
  }
}

function getTabHeading(
  tab: InstallTabKey,
  workspaceName: string,
  inAppBrowserName: string | null,
): { title: string; subtitle: string } {
  switch (tab) {
    case "ios":
      return {
        title: `${workspaceName} iPhone 설치`,
        subtitle: "아래 움직이는 화면을 그대로 따라 Safari에서 3번만 누르면 설치됩니다.",
      };
    case "installed":
      return {
        title: `이미 ${workspaceName} 앱이 설치되어 있어요`,
        subtitle: "지금은 브라우저 탭으로 열려 있어요. 홈 화면 아이콘이나 메뉴에서 앱으로 열 수 있습니다.",
      };
    case "android":
      return {
        title: `${workspaceName} Android 설치`,
        subtitle: "홈 화면에 추가하면 주소창 없이 더 넓고 빠르게 쓰고 푸시 알림도 받을 수 있어요.",
      };
    case "inapp":
      return {
        title: `${inAppBrowserName ?? "인앱"} 브라우저에서는 설치가 제한돼요`,
        subtitle: "Chrome이나 Safari 같은 외부 브라우저로 열어야 앱 설치와 푸시 알림이 정상 동작합니다.",
      };
    case "desktop":
      return {
        title: `${workspaceName} PC 앱으로 설치`,
        subtitle: "주소창 오른쪽 설치 아이콘을 누르면 작업표시줄이나 Dock에 고정됩니다.",
      };
  }
}

/**
 * 로그인 없이 공유·접근 가능한 PWA 전용 설치 안내 페이지 (/install, ADR-0022).
 * 어느 기기에서도 iOS · 이미 설치됨 · Android · 인앱 · PC 애니메이션 가이드를 전환해 확인할 수 있으며,
 * 주소 복사 버튼은 인앱 브라우저 탭에서만 노출합니다.
 */
function InstallAppPage() {
  const branding = useWorkspaceBranding();
  const installState = usePwaInstallState();
  const toast = useToast();

  const [selectedTab, setSelectedTab] = useState<InstallTabKey>(() =>
    resolveInitialTab(installState),
  );
  const [installing, setInstalling] = useState(false);
  const [stepOverride, setStepOverride] = useState<number | null>(null);
  const [showReinstallHelp, setShowReinstallHelp] = useState(false);
  const [showStandaloneGuides, setShowStandaloneGuides] = useState(false);

  const handleTabChange = (next: string) => {
    if (
      next === "ios" ||
      next === "installed" ||
      next === "android" ||
      next === "inapp" ||
      next === "desktop"
    ) {
      setSelectedTab(next);
      setStepOverride(null);
      setShowReinstallHelp(false);
    }
  };

  const handleNativeInstall = async () => {
    setStepOverride(1);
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
          description: "아래 애니메이션의 ‘앱 설치’ 또는 주소창 설치 아이콘을 이용해 주세요.",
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
      toast.show({
        title: "주소를 복사했어요",
        description: "Chrome이나 Safari 주소창에 붙여넣어 열어 주세요.",
        color: "success",
      });
    } catch {
      toast.show({
        title: "주소를 복사하지 못했어요",
        description: "주소창의 URL을 직접 복사해 주세요.",
        color: "warning",
      });
    }
  };

  const currentUrl = typeof window !== "undefined" ? window.location.href : "";
  const chromeIntentUrl =
    installState.deviceKind === "android" && currentUrl
      ? buildAndroidChromeIntentUrl(currentUrl)
      : null;

  const activeScenario: InstallGuideScenario =
    selectedTab === "ios"
      ? "ios"
      : selectedTab === "installed"
        ? "installed_in_browser"
        : selectedTab === "inapp"
          ? "inapp"
          : selectedTab === "desktop"
            ? "desktop"
            : installState.canNativePrompt
              ? "android_prompt"
              : "android_manual";

  const badge = getTabBadge(selectedTab, installState);
  const heading = getTabHeading(selectedTab, branding.name, installState.inAppBrowserName);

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

  const renderGuidePanel = () => (
    <div className="flex flex-col gap-3.5">
      <div className="overflow-x-auto -mx-1 px-1 pb-0.5">
        <Tabs
          value={selectedTab}
          onValueChange={handleTabChange}
          variant="filled"
          size="s"
          label="기기별 설치 안내"
        >
          <TabsList className="w-max min-w-full">
            {INSTALL_TAB_ITEMS.map((item) => (
              <TabsTab key={item.value} value={item.value} className="whitespace-nowrap">
                {item.label}
              </TabsTab>
            ))}
          </TabsList>
        </Tabs>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge color={badge.color} size="s" variant="filled-outlined">
            {badge.label}
          </Badge>
        </div>
        <h2 className="text-[19px] md:text-[21px] leading-tight font-semibold tracking-[-0.02em] text-normal m-0 break-keep">
          {heading.title}
        </h2>
        <p className="text-[13px] leading-5 text-quiet m-0 break-keep">{heading.subtitle}</p>
      </div>

      <PwaInstallAnimator
        scenario={activeScenario}
        workspaceName={branding.name}
        inAppBrowserName={installState.inAppBrowserName}
        activeStepOverride={stepOverride}
        onStepChange={() => setStepOverride(null)}
      />

      {selectedTab === "ios" ? (
        <Callout color="info" icon={<Icon name="bell" variant="duotone" size={18} />}>
          <span className="text-[12.5px] text-normal break-keep">
            홈 화면에 추가된 아이콘으로 앱을 열면 새 메시지 푸시 알림도 받을 수 있어요.
          </span>
        </Callout>
      ) : null}

      {selectedTab === "installed" ? (
        <div className="flex flex-col gap-2">
          <Button
            color="brand"
            variant="accent"
            size="l"
            render={<Link to="/" />}
            className="w-full"
          >
            웹으로 계속 쓰기
          </Button>
          <Button
            variant="plain"
            size="s"
            className="w-full"
            onClick={() => setShowReinstallHelp((prev) => !prev)}
          >
            {showReinstallHelp ? "다시 설치 방법 접기" : "앱을 지우셨나요? 다시 설치 방법 보기"}
          </Button>
          {showReinstallHelp ? (
            <Callout color="neutral" icon={<Icon name="info" variant="duotone" size={18} />}>
              <span className="text-[12.5px] text-normal break-keep">
                브라우저 오른쪽 위 <strong>⋮ → 앱 설치</strong> 또는 상단{" "}
                <strong>Android</strong> 탭 안내를 따라 다시 설치해 주세요.
              </span>
            </Callout>
          ) : null}
        </div>
      ) : null}

      {selectedTab === "android" ? (
        installState.canNativePrompt ? (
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
        ) : (
          <Callout color="neutral" icon={<Icon name="check-circle" variant="duotone" size={18} />}>
            <span className="text-[12.5px] text-normal break-keep">
              브라우저 메뉴에 <strong>‘앱 열기’</strong>가 보인다면 이미 설치된 상태예요.
            </span>
          </Callout>
        )
      ) : null}

      {selectedTab === "inapp" ? (
        <div className="flex flex-col gap-2">
          {chromeIntentUrl ? (
            <Button
              color="brand"
              variant="accent"
              size="l"
              className="w-full"
              href={chromeIntentUrl}
              start={<Icon name="external-link" size={16} />}
            >
              Chrome으로 바로 열기
            </Button>
          ) : null}
          <Button
            variant={chromeIntentUrl ? "outlined" : "accent"}
            color={chromeIntentUrl ? "neutral" : "brand"}
            size="l"
            className="w-full"
            start={<Icon name="copy" size={16} />}
            onClick={() => void handleCopyInstallUrl()}
          >
            주소 복사하기 (외부 브라우저 붙여넣기용)
          </Button>
        </div>
      ) : null}

      {selectedTab === "desktop" ? (
        installState.canNativePrompt ? (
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
        ) : (
          <Callout color="neutral" icon={<Icon name="info" variant="duotone" size={18} />}>
            <span className="text-[12.5px] text-normal break-keep">
              메뉴에 <strong>‘앱에서 열기’</strong>가 보이면 이미 설치된 상태예요. 최신 Chrome ·
              Edge에서 가장 잘 동작해요.
            </span>
          </Callout>
        )
      ) : null}
    </div>
  );

  return (
    <EntryStageShell
      ariaLabel={`${branding.name} 앱 설치 안내`}
      mobileBannerHeight={152}
      tall
      centerContent
      footer={footer}
    >
      {installState.environment === "standalone" ? (
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <Badge color="success" size="s" variant="filled-outlined" className="w-fit">
              설치 완료
            </Badge>
            <h1 className="text-[22px] md:text-[24px] leading-tight font-semibold tracking-[-0.02em] text-normal m-0">
              {branding.name} 앱으로 실행 중이에요
            </h1>
          </div>
          <Callout color="success" icon={<Icon name="check-circle" variant="duotone" size={18} />}>
            <span className="text-[13px] text-normal break-keep">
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
          <Button
            variant="plain"
            size="s"
            className="w-full"
            onClick={() => setShowStandaloneGuides((prev) => !prev)}
          >
            {showStandaloneGuides ? "다른 기기 설치 안내 접기" : "다른 기기 설치 안내 보기"}
          </Button>
          {showStandaloneGuides ? renderGuidePanel() : null}
        </div>
      ) : (
        renderGuidePanel()
      )}
    </EntryStageShell>
  );
}
