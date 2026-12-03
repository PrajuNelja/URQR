import { defineConfig } from 'vite';
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from "node:url";

// Base64 SVG Icon (URQR Logo Placeholder)
const defaultIcon = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxMDAgMTAwIj48cmVjdCB3aWR0aD0iMTAwIiBoZWlnaHQ9IjEwMCIgcng9IjIwIiBmaWxsPSIjOEI1RTNDIi8+PHRleHQgeD0iNTAlIiB5PSI1MCUiIGZvbnQtc2l6ZT0iNTAiIGZpbGw9IndoaXRlIiB0ZXh0LWFuY2hvcj0ibWlkZGxlIiBkeT0iLjNlbSIgZm9udC1mYW1pbHk9InNlcmlmIj5VPC90ZXh0Pjwvc3ZnPg==";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons.svg'],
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
            src: defaultIcon,
            sizes: '192x192',
            type: 'image/svg+xml',
            purpose: 'any'
          },
          {
            src: defaultIcon,
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'any'
          }
        ],
        shortcuts: [
          {
            name: 'POS Billing',
            short_name: 'Billing',
            description: 'Open counter billing screen',
            url: '/pos/billing',
            icons: [{ src: defaultIcon, sizes: '192x192', type: 'image/svg+xml' }]
          },
          {
            name: 'Operations Dashboard',
            short_name: 'Dashboard',
            description: 'View live orders and daily sales',
            url: '/pos/dashboard',
            icons: [{ src: defaultIcon, sizes: '192x192', type: 'image/svg+xml' }]
          },
          {
            name: 'Menu Management',
            short_name: 'Menu',
            description: 'Manage categories, menu items, and availability',
            url: '/pos/menu',
            icons: [{ src: defaultIcon, sizes: '192x192', type: 'image/svg+xml' }]
          },
          {
            name: 'Manager Login',
            short_name: 'Login',
            description: 'Sign in to URQR Manager POS',
            url: '/login',
            icons: [{ src: defaultIcon, sizes: '192x192', type: 'image/svg+xml' }]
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
    // ADDED: Proxy rules for Spring Boot backend
    proxy: {
      '/api/v1': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
      '/actuator': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
      '/connection/websocket': {
        target: 'http://localhost:8000',
        ws: true,
        changeOrigin: true,
      },
    }
  },
});