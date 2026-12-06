import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Preload only the fonts above the fold (prompt §4.3): IBM Plex Sans Arabic 400/600, Noto Kufi Arabic 700.
const PRELOAD = /(ibm-plex-sans-arabic-arabic-(400|600)|noto-kufi-arabic-arabic-700)-normal-[^/]*\.woff2$/
const preloadFonts = (): Plugin => ({
  name: 'tibyan-preload-fonts',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: (_html, ctx) =>
      Object.keys(ctx.bundle ?? {})
        .filter((f) => PRELOAD.test(f))
        .map((f) => ({
          tag: 'link',
          attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `/${f}`, crossorigin: '' },
          injectTo: 'head' as const,
        })),
  },
})

export default defineConfig({
  plugins: [
    react(),
    preloadFonts(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      manifestFilename: 'manifest.webmanifest',
      injectManifest: { globPatterns: ['**/*.{js,css,html,svg,png}'], globIgnores: ['**/examples/**', '**/*.{woff,ttf}'], maximumFileSizeToCacheInBytes: 2_000_000 },
      manifest: {
        name: 'تبيان',
        short_name: 'تبيان',
        description: 'محاضرات ودروس مترجمة بإشراف المرجعية العلمية',
        lang: 'ar',
        dir: 'rtl',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        theme_color: '#228578',
        background_color: '#F3EFDE',
        icons: [
          { src: '/brand/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/brand/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/brand/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  server: { proxy: { '/api': 'http://localhost:8000' } },
})
