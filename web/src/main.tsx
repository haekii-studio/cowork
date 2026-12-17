import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { configureIcons } from "@haekii-studio/ui/core/icons";
import { iconsForCore } from "@haekii-studio/ui/assets/icons";
import { queryClient } from "@/app/providers/query-client";
import { initThemeOnBoot } from "@/app/providers/theme-store";
import { router } from "@/app/router/router";
import "@/app/styles/den.css";

configureIcons(iconsForCore("duotone"));
initThemeOnBoot();

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("#root 엘리먼트를 찾을 수 없습니다.");
}

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
