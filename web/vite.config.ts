import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    preact(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'script-defer',
      includeAssets: ['icons/*.png', 'icons/*.svg', 'logo.svg'],
      manifest: {
        name: 'OffRoadMap',
        short_name: 'OffRoadMap',
        description: 'Offline offroad térkép Európához – saját szerverről',
        lang: 'hu',
        theme_color: '#0d1410',
        background_color: '#0d1410',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/tiles\//, /^\/map-assets\//],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/map-assets/'),
            handler: 'CacheFirst',
            options: { cacheName: 'map-assets', expiration: { maxEntries: 3000, maxAgeSeconds: 365 * 86400 } },
          },
          {
            // Tiles viewed online are kept for a while, so recently visited areas work offline too
            urlPattern: ({ url }) => url.pathname.startsWith('/tiles/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'tiles',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 6000, maxAgeSeconds: 30 * 86400, purgeOnQuotaError: true },
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api/photos/'),
            handler: 'CacheFirst',
            options: { cacheName: 'photos', cacheableResponse: { statuses: [200] }, expiration: { maxEntries: 1000 } },
          },
        ],
      },
    }),
  ],
  server: {
    proxy: {
      '/api': 'http://localhost:8080',
      '/tiles': 'http://localhost:8080',
      '/map-assets': 'http://localhost:8080',
    },
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
