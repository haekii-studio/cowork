import path from "node:path";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    tanstackRouter({
      target: "react",
      routesDirectory: "./src/pages",
      generatedRouteTree: "./src/app/router/routeTree.gen.ts",
      autoCodeSplitting: true,
    }),
    react(),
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
          /^\/manifest\.webmanifest$/,
        ],
      },
    }),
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
      "/manifest.webmanifest": {
        target: "http://127.0.0.1:3000",
        changeOrigin: true,
      },
    },
  },
});
