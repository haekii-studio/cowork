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
    schemeStorageKey: "fellow:hkui:color-scheme",
    scaleStorageKey: "fellow:hkui:scale",
    brandStorageKey: "fellow:boot-brand:v1",
  });

  const surfaceInitScript =
    `(function(){function get(k){try{return localStorage.getItem(k);}catch(_){return null;}}function first(ks){for(var i=0;i<ks.length;i++){var v=get(ks[i]);if(v!==null)return v;}return null;}var r=document.documentElement;var rl=first(["fellow:v2:layout","cowork:v2:layout","coop:v2:layout"]);r.setAttribute("data-fellow-layout",(rl==="flat"||rl==="split")?"flat":"inset");var m="solid",d="flat";var rm=first(["fellow:hkui:material","cowork:hkui:material","coop:hkui:material"]);if(rm==="solid"||rm==="frost"){m=rm;}else if(rm==="glass"){m="frost";}else{var rt=first(["fellow:hkui:transparency","cowork:hkui:transparency"]);if(rt==="frosted"){m="frost";}else if(rt==="solid"){m="solid";}}var rd=first(["fellow:hkui:depth","cowork:hkui:depth","coop:hkui:depth"]);if(rd==="flat"||rd==="raised"){d=rd;}else{var rdl=first(["fellow:hkui:depth-level","cowork:hkui:depth-level"]);if(rdl==="soft"||rdl==="deep"){d="raised";}else if(rdl==="flat"){d="flat";}}var p={solid:{flat:["solid","flat",100,100,0,0],raised:["solid","raised",100,100,0,32]},frost:{flat:["frost","flat",84,78,14,0],raised:["frost","raised",84,78,14,32]}}[m][d];r.setAttribute("data-hkui-material",p[0]);r.setAttribute("data-hkui-depth",p[1]);r.style.setProperty("--hkui-thm-shadow-strength",p[5]+"%");r.style.setProperty("--fellow-surface-opacity",p[2]+"%");r.style.setProperty("--fellow-surface-opacity-dark",p[3]+"%");r.style.setProperty("--fellow-surface-blur",p[4]+"px");var cs=first(["fellow:hkui:color-scheme","cowork:hkui:color-scheme","den:hkui:color-scheme"]);var dk=cs==="dark"||(cs!=="light"&&window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches);var mob=window.matchMedia&&window.matchMedia("(max-width: 767px)").matches;var tc=dk?(mob?"#14161b":"#121418"):(mob?"#ffffff":"#f4f4f6");var tm=document.querySelector('meta[name="theme-color"]');if(!tm){tm=document.createElement("meta");tm.name="theme-color";document.head.appendChild(tm);}tm.content=tc;})();`;

  return {
    name: "fellow-boot-cover",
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
              strategies: "injectManifest",
              srcDir: "src",
              filename: "sw.ts",
              registerType: "prompt",
              // 백그라운드 복귀·주기 점검과 controllerchange 리로드를 직접 제어하기 위해 자동 registerSW.js 주입을 끕니다.
              injectRegister: false,
              // /manifest.webmanifest는 NestJS 서버가 워크스페이스 브랜딩에 맞춰 동적으로 생성합니다.
              manifest: false,
              // public/ 내 svg·png는 globPatterns가 포함하고 webp·woff2는 src/sw.ts 런타임 캐시로 분리해 프리캐시 중복을 제거합니다.
              injectManifest: {
                globPatterns: ["**/*.{js,css,html,svg,png}"],
                maximumFileSizeToCacheInBytes: 1 * 1024 * 1024,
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
