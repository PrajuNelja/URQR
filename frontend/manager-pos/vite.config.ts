/// <reference types="vitest/config" />
import { defineConfig, type ProxyOptions } from 'vite';
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from "node:url";

const sharedBackendProxy: Record<string, ProxyOptions> = {
  '/api/v1': {
    target: 'http://localhost:8080',
    changeOrigin: true,
    headers: {
      Origin: 'http://localhost:5173',
    },
    configure: (proxy) => {
      proxy.on('proxyReq', (proxyReq) => {
        proxyReq.setHeader('origin', 'http://localhost:5173');
      });
    },
  },
  '/actuator': {
    target: 'http://localhost:8080',
    changeOrigin: true,
  },
  '/connection/websocket': {
    target: 'http://localhost:8000',
    ws: true,
    changeOrigin: true,
    headers: {
      Origin: 'http://localhost:5173',
    },
    configure: (proxy) => {
      proxy.on('proxyReq', (proxyReq) => {
        proxyReq.setHeader('origin', 'http://localhost:5173');
      });
      proxy.on('proxyReqWs', (proxyReq) => {
        proxyReq.setHeader('origin', 'http://localhost:5173');
      });
    },
  },
};

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      devOptions: {
        enabled: true,
      },
      includeAssets: ['favicon.svg', 'icons.svg', 'pwa-192x192.png', 'pwa-512x512.png'],
      manifest: {
        id: '/',
        name: 'URQR Manager POS',
        short_name: 'URQR POS',
        description: 'Standalone Manager POS',
        start_url: '/pos/billing',
        scope: '/',
        theme_color: '#8B5E3C',
        background_color: '#F5EEE0',
        display: 'standalone',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ],
        shortcuts: [
          {
            name: 'POS Billing',
            short_name: 'Billing',
            description: 'Open counter billing screen',
            url: '/pos/billing',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }]
          },
          {
            name: 'Operations Dashboard',
            short_name: 'Dashboard',
            description: 'View live orders and daily sales',
            url: '/pos/dashboard',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }]
          },
          {
            name: 'Menu Management',
            short_name: 'Menu',
            description: 'Manage categories, menu items, and availability',
            url: '/pos/menu',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }]
          },
          {
            name: 'Manager Login',
            short_name: 'Login',
            description: 'Sign in to URQR Manager POS',
            url: '/login',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }]
          }
        ]
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        globIgnores: ['**/mockServiceWorker.js'],
        navigateFallbackDenylist: [/^\/api\//, /^\/actuator\//, /^\/connection\//],
        runtimeCaching: [
          {
            urlPattern: /\/api\/v1\/menu\/items(?:\/all)?(?:\?.*)?$/i,
            handler: 'NetworkFirst',
            method: 'GET',
            options: {
              cacheName: 'api-menu-items',
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [200] }
            }
          },
          {
            urlPattern: /\/api\/v1\/reports\/daily-sales(?:\?.*)?$/i,
            handler: 'NetworkFirst',
            method: 'GET',
            options: {
              cacheName: 'api-daily-sales',
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [200] }
            }
          },
          ...(['POST', 'PUT', 'PATCH', 'DELETE'] as const).map((method) => ({
            urlPattern: /\/api\/v1\/.*/i,
            handler: 'NetworkOnly' as const,
            method,
          })),
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'NetworkFirst', // <-- CHANGED TO NETWORK FIRST
            options: {
              cacheName: 'google-fonts-stylesheets',
              networkTimeoutSeconds: 3,
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] }
            }
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'NetworkFirst', // <-- CHANGED TO NETWORK FIRST
            options: {
              cacheName: 'google-fonts-webfonts',
              networkTimeoutSeconds: 3,
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] }
            }
          }
        ]
      }
    })
  ],

  build: {
    chunkSizeWarningLimit: 3000,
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
            id.includes("node_modules/react-router") ||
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
      "@": fileURLToPath(
        new URL("./src", import.meta.url)
      ),
    },
  },

  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    allowedHosts: ["pos.neljatech.in", "localhost", "127.0.0.1"],
    proxy: sharedBackendProxy,
  },

  preview: {
    host: "0.0.0.0",
    port: 4173,
    strictPort: true,
    allowedHosts: ["pos.neljatech.in", "localhost", "127.0.0.1"],
    proxy: sharedBackendProxy,
  },

  test: {
    dir: fileURLToPath(new URL("./src", import.meta.url)),
    setupFiles: [fileURLToPath(new URL("./src/test/setup.ts", import.meta.url))],
  },
});