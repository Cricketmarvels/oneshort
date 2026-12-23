import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const apiTarget = process.env.VITE_API_PROXY ?? "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icons/*.png", "og/*.png"],
      manifest: {
        name: "OneShort",
        short_name: "OneShort",
        id: "/",
        description: "Never one short again. Find cricket games near you, fill your XI and split match fees.",
        categories: ["sports", "social"],
        theme_color: "#f8f7f4",
        background_color: "#f8f7f4",
        display: "standalone",
        orientation: "portrait",
        start_url: "/",
        scope: "/",
        shortcuts: [
          { name: "Games near me", url: "/matches", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
          { name: "My fees", url: "/payments", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
          { name: "Leaderboard", url: "/players", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
        ],
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//, /^\/uploads\//, /^\/classic\//, /^\/map\//],
        runtimeCaching: [{ urlPattern: /^\/api\/v1\/media\//, handler: "CacheFirst", options: { cacheName: "media", expiration: { maxEntries: 200, maxAgeSeconds: 7 * 86_400 } } }],
      },
      srcDir: "src",
      filename: "sw.ts",
      strategies: "injectManifest",
      injectManifest: { globPatterns: ["**/*.{js,css,html,woff2,png,svg}"], globIgnores: ["**/images/*.jpg"], maximumFileSizeToCacheInBytes: 3 * 1024 * 1024 },
    }),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@cm/shared": fileURLToPath(new URL("../shared/src/index.ts", import.meta.url)),
    },
  },
  server: {
    port: 5174,
    allowedHosts: [".trycloudflare.com", "oneshort.co"],
    proxy: {
      "/api": { target: apiTarget, changeOrigin: true, ws: true },
      "/uploads": { target: apiTarget, changeOrigin: true },
    },
  },
  build: { sourcemap: false },
});
