import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { fileURLToPath, URL } from "node:url";

const sharedBackendProxy = {
  "/api/v1": {
    target: "http://localhost:8080",
    changeOrigin: true,
    headers: {
      Origin: "http://localhost:4174",
    },
  },
  "/actuator": {
    target: "http://localhost:8080",
    changeOrigin: true,
  },
  "/connection/websocket": {
    target: "http://localhost:8000",
    ws: true,
    changeOrigin: true,
    headers: {
      Origin: "http://localhost:4174",
    },
  },
};

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      devOptions: {
        enabled: true,
      },
      includeAssets: ["favicon.svg", "pwa-192x192.png", "pwa-512x512.png"],
      manifest: {
        id: "/",
        name: "URQR Table Ordering",
        short_name: "URQR Order",
        description: "Mobile QR Dining Menu, Cart & Live Kitchen Tracking",
        start_url: "/",
        scope: "/",
        theme_color: "#8B5E3C",
        background_color: "#F5EEE0",
        display: "standalone",
        orientation: "portrait",
        icons: [
          {
            src: "/pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
        navigateFallbackDenylist: [/^\/api\//, /^\/actuator\//, /^\/connection\//],
        runtimeCaching: [
          {
            urlPattern: /\/api\/v1\/public\/orders\/.*/i,
            handler: "NetworkOnly",
            method: "GET",
          },
          {
            urlPattern: /\/api\/v1\/public\/h\/[^/]+\/t\/[^/]+\/menu(?:\?.*)?$/i,
            handler: "NetworkFirst",
            method: "GET",
            options: {
              cacheName: "customer-public-menu",
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 6 },
              cacheableResponse: { statuses: [200] },
            },
          },
          ...(["POST", "PUT", "PATCH", "DELETE"] as const).map((method) => ({
            urlPattern: /\/api\/v1\/.*/i,
            handler: "NetworkOnly" as const,
            method,
          })),
        ],
      },
    }),
  ],

  build: {
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/lucide-react")) {
            return "vendor-icons";
          }
          if (id.includes("node_modules/@tanstack")) {
            return "vendor-tanstack";
          }
          if (
            id.includes("node_modules/react-dom") ||
            id.includes("node_modules/react/")
          ) {
            return "vendor-react";
          }
        },
      },
    },
  },

  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@urqr/types": fileURLToPath(
        new URL("../../packages/types/ZodSchema/index.ts", import.meta.url),
      ),
    },
  },

  server: {
    host: "0.0.0.0",
    port: 5174,
    strictPort: true,
    allowedHosts: ["order.neljatech.in"],
    proxy: sharedBackendProxy,
  },

  preview: {
    host: "0.0.0.0",
    port: 4174,
    strictPort: true,
    allowedHosts: ["order.neljatech.in"],
    proxy: sharedBackendProxy,
  },

  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    globals: false,
  },
});
