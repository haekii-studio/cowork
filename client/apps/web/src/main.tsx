import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { configureIcons } from "@haekii-studio/ui/core/icons";
import { solarCoreIcons } from "@/shared/ui/icon";
import { queryClient } from "@/shared/api/query-client";
import { initThemeOnBoot } from "@/shared/model/theme-store";
import { BootCoverController } from "@/app/router/boot-cover-controller";
import { router } from "@/app/router/router";
import { registerFellowPwa } from "@/app/pwa/register-pwa";
import { initDesktopHostCatalog } from "@/features/hosts";
import { initPwaInstallStore } from "@/shared/platform/pwa-install-store";
import { initPwaShellRuntime } from "@/shared/platform/pwa-shell";
import { installMobileBackdropGuard } from "@/shared/platform/mobile-backdrop-guard";
import { isDesktopRuntime } from "@/shared/platform/runtime";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "@fontsource-variable/jetbrains-mono";
import "@/app/styles/fellow-base.css";
import "@/app/styles/fellow-theme.css";
import "@/app/styles/fellow.css";

configureIcons(solarCoreIcons("duotone"));
initThemeOnBoot();
if (isDesktopRuntime()) {
  document.documentElement.setAttribute("data-fellow-desktop", "win32");
}

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("#root 엘리먼트를 찾을 수 없습니다.");
}

function mountApp() {
  createRoot(rootEl!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <BootCoverController router={router} />
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
}

if (isDesktopRuntime()) {
  void initDesktopHostCatalog().finally(mountApp);
} else {
  installMobileBackdropGuard();
  initPwaShellRuntime();
  initPwaInstallStore();
  registerFellowPwa((path) => {
    void router.navigate({ href: path });
  });
  mountApp();
}
