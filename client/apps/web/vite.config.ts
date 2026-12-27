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
    `(function(){function rf(ks){for(var i=0;i<ks.length;i++){try{var v=localStorage.getItem(ks[i]);if(v!==null)return v;}catch(_){}}return null;}var r=document.documentElement;var t="solid",dl="flat";try{var rt=rf(["cowork:hkui:transparency"]);if(rt==="solid"||rt==="frosted"){t=rt;}else{var lm=rf(["cowork:hkui:material","coop:hkui:material"]);if(lm==="frost"||lm==="glass")t="frosted";}var rd=rf(["cowork:hkui:depth-level"]);if(rd==="flat"||rd==="soft"||rd==="deep"){dl=rd;}else{var ld=rf(["cowork:hkui:depth","coop:hkui:depth"]);if(ld==="raised"){var lm2=rf(["cowork:hkui:material","coop:hkui:material"]);var ls=Number(rf(["cowork:hkui:shadow-strength","coop:hkui:shadow-strength"]));dl=(lm2==="glass"||(isFinite(ls)&&ls>=40))?"deep":"soft";}}}catch(_){}var p={solid:{flat:["solid","flat",100,100,0,0],soft:["solid","raised",100,100,0,28],deep:["solid","raised",100,100,0,64]},frosted:{flat:["frost","flat",84,78,14,0],soft:["frost","raised",82,76,16,28],deep:["glass","raised",76,64,20,56]}}[t][dl];r.setAttribute("data-hkui-material",p[0]);r.setAttribute("data-hkui-depth",p[1]);r.style.setProperty("--hkui-thm-glass-opacity",p[2]+"%");r.style.setProperty("--hkui-thm-shadow-strength",p[5]+"%");r.style.setProperty("--cowork-surface-opacity",p[2]+"%");r.style.setProperty("--cowork-surface-opacity-dark",p[3]+"%");r.style.setProperty("--cowork-surface-blur",p[4]+"px");})();`;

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
              // 백그라운드 복귀·주기 점검과 controllerchange 리로드를 직접 제어하기 위해 자동 registerSW.js 주입을 끕니다.
              injectRegister: false,
              // /manifest.webmanifest는 NestJS 서버가 워크스페이스 브랜딩에 맞춰 동적으로 생성합니다.
              manifest: false,
              // public/ 내 svg·png는 globPatterns가 포함하고 webp·woff2는 런타임 캐시로 분리해 프리캐시 중복을 제거합니다.
              workbox: {
                globPatterns: ["**/*.{js,css,html,svg,png}"],
                maximumFileSizeToCacheInBytes: 1 * 1024 * 1024,
                runtimeCaching: [
                  {
                    urlPattern: ({ request, url }) =>
                      request.destination === "font" || /\.woff2$/i.test(url.pathname),
                    handler: "CacheFirst",
                    options: {
                      cacheName: "cowork-fonts",
                      expiration: {
                        maxEntries: 120,
                        maxAgeSeconds: 60 * 60 * 24 * 365,
                      },
                      cacheableResponse: {
                        statuses: [0, 200],
                      },
                    },
                  },
                  {
                    urlPattern: ({ url }) => /\.webp$/i.test(url.pathname),
                    handler: "CacheFirst",
                    options: {
                      cacheName: "cowork-webp",
                      expiration: {
                        maxEntries: 60,
                        maxAgeSeconds: 60 * 60 * 24 * 30,
                      },
                      cacheableResponse: {
                        statuses: [0, 200],
                      },
                    },
                  },
                ],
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
