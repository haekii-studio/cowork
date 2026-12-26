import path from "node:path";
import { createBootCoverMarkup, createBootInitScript } from "@haekii-studio/ui/core/boot-cover";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";

function bootCoverPlugin(): Plugin {
  const cover = createBootCoverMarkup();
  const initScript = createBootInitScript({
    theme: "neutral",
    schemeStorageKey: "den:hkui:color-scheme",
    scaleStorageKey: "den:hkui:scale",
    brandStorageKey: "den:boot-brand:v1",
  });

  return {
    name: "den-boot-cover",
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        const withHead = html.replace(
          "</head>",
          `    <script>${initScript}</script>\n    <style id="${cover.styleId}">${cover.style}</style>\n  </head>`,
        );
        return withHead.replace(
          '<div id="root"></div>',
          `<div id="root"></div>\n    ${cover.html}`,
        );
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  const isDesktopTarget = mode === "desktop" || process.env.VITE_APP_TARGET === "desktop";

  return {
    plugins: [
      tanstackRouter({
        target: "react",
        routesDirectory: "./src/pages",
        generatedRouteTree: "./src/app/router/routeTree.gen.ts",
        autoCodeSplitting: true,
      }),
      react(),
      tailwindcss(),
      bootCoverPlugin(),
      // Electron/Capacitor 앱 내장 빌드에서는 Service Worker가 커스텀 스킴과 충돌하므로 비활성화합니다.
      ...(!isDesktopTarget
        ? [
            VitePWA({
              registerType: "autoUpdate",
              // /manifest.webmanifest는 NestJS 서버가 워크스페이스 브랜딩에 맞춰 동적으로 생성합니다.
              manifest: false,
              includeAssets: ["den-icon.svg", "brand/*"],
              workbox: {
                globPatterns: ["**/*.{js,css,html,svg,png,webp,woff2}"],
                maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
                navigateFallbackDenylist: [
                  /^\/api\//,
                  /^\/mcp/,
                  /^\/\.well-known\//,
                  /^\/oauth\/(token|register|revoke)$/,
                  /^\/manifest\.webmanifest$/,
                ],
              },
            }),
          ]
        : []),
    ],
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "./src"),
      },
      dedupe: ["react", "react-dom"],
    },
    server: {
      port: 5173,
      proxy: {
        "/api": {
          target: "http://127.0.0.1:3000",
          changeOrigin: true,
        },
        "/mcp": {
          target: "http://127.0.0.1:3000",
          changeOrigin: true,
        },
        "/.well-known": {
          target: "http://127.0.0.1:3000",
          changeOrigin: true,
        },
        "/oauth/token": {
          target: "http://127.0.0.1:3000",
          changeOrigin: true,
        },
        "/oauth/register": {
          target: "http://127.0.0.1:3000",
          changeOrigin: true,
        },
        "/oauth/revoke": {
          target: "http://127.0.0.1:3000",
          changeOrigin: true,
        },
        "/manifest.webmanifest": {
          target: "http://127.0.0.1:3000",
          changeOrigin: true,
        },
      },
    },
  };
});
