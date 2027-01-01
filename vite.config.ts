import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  server: {
    host: '0.0.0.0',
    port: 5173,
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2500,
  },
  plugins: [
    VitePWA({
      strategies: 'generateSW',
      // Never auto-reload mid-run: the player must confirm the update prompt.
      registerType: 'prompt',
      injectRegister: null,
      // Manifest icons live in public/ and are already matched by workbox.globPatterns;
      // disabling this avoids duplicate precache entries.
      includeManifestIcons: false,
      manifest: {
        name: '卡门线突围',
        short_name: '卡门线突围',
        description: '卡门线突围 Karman Breach — 从地表一路战至深空的纵版弹幕射击游戏',
        lang: 'zh-CN',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#02030c',
        background_color: '#02030c',
        // base is './' so keep start_url / scope relative to the manifest location.
        start_url: './',
        scope: './',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'pwa-192x192-maskable.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'pwa-512x512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Phaser bundle is ~1.9 MB; keep headroom above Workbox's default 2 MiB limit.
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,svg,png,webp,woff2,mp3,ogg,wav,json}'],
        // HD hot-plug assets (public/assets/hd/**) must NEVER enter the first-load
        // precache: the app shell stays well under 5 MiB and the game runs with
        // zero external files. HD stages are cached on demand by runtimeCaching.
        globIgnores: ['assets/hd/**'],
        cleanupOutdatedCaches: true,
        navigateFallback: 'index.html',
        runtimeCaching: [
          {
            // The HD manifest must never be pinned by CacheFirst for 90 days:
            // removing retired fighter/enemy/boss skins has to reach existing
            // PWA installs on their next online launch. NetworkFirst with a
            // short timeout keeps offline play intact.
            urlPattern: /\/assets\/hd\/manifest\.json$/i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'kb-hd-manifest-v2',
              networkTimeoutSeconds: 3,
              expiration: { maxEntries: 1, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [0, 200] },
              matchOptions: { ignoreSearch: true },
            },
          },
          {
            // Per-stage HD WebP diffuse / normal maps, atlases and CC0
            // OGG/MP3 samples: once a player loads a stage's HD terrain it
            // stays offline forever (CacheFirst, 60 entries / 90 days).
            // v2 cache name forces cleanupOutdatedCaches to purge the legacy
            // v1 cache (which held retired HD fighter/enemy/boss skins).
            urlPattern: /\/assets\/hd\/.*\.(?:webp|png|ogg|mp3|json)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'kb-hd-assets-v2',
              expiration: {
                maxEntries: 60,
                maxAgeSeconds: 90 * 24 * 60 * 60,
                purgeOnQuotaError: true,
              },
              cacheableResponse: { statuses: [0, 200] },
              matchOptions: { ignoreSearch: true },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
});
