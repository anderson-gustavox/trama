import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { VitePWA } from 'vite-plugin-pwa'

// GitHub Pages serve em /<repositorio>/; Vercel/local em /. O workflow define VITE_BASE.
const base = process.env.VITE_BASE ?? '/'

export default defineConfig(({ mode }) => ({
  base,
  plugins: [
    react(),
    tailwindcss(),
    // `npm run dev:https`: certificado local para testar câmera no celular pela rede
    ...(mode === 'https' ? [basicSsl()] : []),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'Trama',
        short_name: 'Trama',
        description: 'Acompanhe leituras e conecte seus destaques.',
        lang: 'pt-BR',
        start_url: base,
        scope: base,
        id: base,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0b0b10',
        theme_color: '#0b0b10',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Motor de OCR (~15 MB): fora da instalação; guardado no primeiro uso (runtimeCaching abaixo)
        globIgnores: ['tesseract/**'],
        navigateFallback: `${base}index.html`,
        // O retorno do OAuth não deve ser servido pelo cache
        navigateFallbackDenylist: [/^\/auth\/v1\//],
        runtimeCaching: [
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.includes('/tesseract/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'ocr',
              expiration: { maxEntries: 20 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Capas de livros (Amazon, Google Livros, Open Library, proxy de cor): disponíveis offline
            urlPattern: ({ url }) =>
              /(^|\.)(images-amazon\.com|books\.google\.com|googleusercontent\.com|covers\.openlibrary\.org|archive\.org|wsrv\.nl)$/.test(url.hostname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'capas',
              expiration: { maxEntries: 600, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
}))
