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
    schemeStorageKey: "cowork:hkui:color-scheme",
    scaleStorageKey: "cowork:hkui:scale",
    brandStorageKey: "cowork:boot-brand:v1",
  });

  const surfaceInitScript =
    `(function(){function rg(k,l){try{var v=localStorage.getItem(k);return v!==null?v:localStorage.getItem(l);}catch(_){return null;}}var r=document.documentElement;var m="solid",dp="flat",op=84,bl=14,sh=32;try{var rm=rg("cowork:hkui:material","coop:hkui:material");if(rm==="frost"||rm==="glass")m=rm;var rd=rg("cowork:hkui:depth","coop:hkui:depth");if(rd==="raised")dp="raised";var ro=Number(rg("cowork:hkui:surface-opacity","coop:hkui:surface-opacity"));if(isFinite(ro)&&ro>=50&&ro<=96)op=Math.round(ro);var rb=Number(rg("cowork:hkui:surface-blur","coop:hkui:surface-blur"));if(isFinite(rb)&&rb>=0&&rb<=32)bl=Math.round(rb);var rs=Number(rg("cowork:hkui:shadow-strength","coop:hkui:shadow-strength"));if(isFinite(rs)&&rs>=0&&rs<=80)sh=Math.round(rs);}catch(_){}r.setAttribute("data-hkui-material",m);r.setAttribute("data-hkui-depth",dp);var doff=m==="glass"?12:6;r.style.setProperty("--hkui-thm-glass-opacity",op+"%");r.style.setProperty("--hkui-thm-shadow-strength",sh+"%");r.style.setProperty("--cowork-surface-opacity",op+"%");r.style.setProperty("--cowork-surface-opacity-dark",Math.max(38,op-doff)+"%");r.style.setProperty("--cowork-surface-blur",bl+"px");})();`;

  return {
    name: "cowork-boot-cover",
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        const withHead = html.replace(
          "</head>",
          `    <script>${initScript}${surfaceInitScript}</script>\n    <style id="${cover.styleId}">${cover.style}</style>\n  </head>`,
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
              includeAssets: ["cowork-icon.svg", "brand/*"],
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
