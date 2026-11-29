import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// tsconfig only loads vite/client types (no @types/node), so declare the one Node global used here.
declare const process: { env: Record<string, string | undefined> }

// GitHub Pages project sites are served from /<repo>/. BASE_PATH is set only by the deploy workflow;
// dev, preview, Vitest and the Playwright e2e tests keep using '/'.
const basePath = (process.env.BASE_PATH ?? '').replace(/^\/+|\/+$/g, '')
const base = basePath ? `/${basePath}/` : '/'
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      base,
      scope: base,
      registerType: 'autoUpdate',
      includeAssets: ['app-icon.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        id: base,
        name: 'Strong at Home',
        short_name: 'Strong',
        description: 'A private, personal workout log.',
        lang: 'en',
        theme_color: '#f6f5f0',
        background_color: '#f6f5f0',
        display: 'standalone',
        orientation: 'portrait',
        scope: base,
        start_url: base,
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'app-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        cacheId: 'strong-at-home',
        cleanupOutdatedCaches: true,
        navigateFallback: `${base}index.html`,
        navigateFallbackAllowlist: [new RegExp('^' + escapeRegExp(base))],
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest,woff2}'],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: './src/test-setup.ts',
  },
})
