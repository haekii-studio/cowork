import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button, useToast } from "@haekii-studio/ui-react";
import {
  triggerNativeInstallPrompt,
  usePwaInstallState,
} from "@/shared/platform/pwa-install-store";
import { isDesktopRuntime } from "@/shared/platform/runtime";
import { Icon } from "@/shared/ui/icon";

/**
 * 로그인 화면 하단에 배치하는 컴팩트 PWA 설치 진입점입니다.
 */
export function PwaInstallLoginAction() {
  const desktop = isDesktopRuntime();
  const installState = usePwaInstallState();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  if (desktop || installState.standalone || installState.installed) {
    return null;
  }

  const handleInstall = async () => {
    setBusy(true);
    try {
      const outcome = await triggerNativeInstallPrompt();
      if (outcome === "accepted") {
        toast.show({ title: "앱으로 설치했어요", color: "success" });
      }
    } finally {
      setBusy(false);
    }
  };

  if (installState.canNativePrompt) {
    return (
      <div className="flex items-center justify-center gap-2 pt-1">
        <Button
          type="button"
          variant="outlined"
          size="s"
          loading={busy}
          start={<Icon name="download" size={14} />}
          onClick={() => void handleInstall()}
        >
          앱으로 설치
        </Button>
        <Link
          to="/install"
          className="text-[12px] text-quiet hover:text-normal transition-colors px-1.5"
        >
          설치 안내
        </Link>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center pt-1">
      <Button
        type="button"
        variant="outlined"
        size="s"
        render={<Link to="/install" />}
        start={<Icon name="smartphone" size={14} />}
      >
        앱으로 설치하기
      </Button>
    </div>
  );
}
