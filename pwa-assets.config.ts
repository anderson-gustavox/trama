import {
  defineConfig,
  minimal2023Preset as preset,
} from '@vite-pwa/assets-generator/config'

// Gera os ícones do PWA a partir de public/favicon.svg.
// Rode com: npm run generate-pwa-assets
export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...preset,
    // Fundo escuro do tema e margem. O desenho do SVG já tem respiro interno,
    // então 10% basta para ficar dentro da "zona segura" (círculo de 80%) do maskable
    maskable: {
      ...preset.maskable,
      padding: 0.1,
      resizeOptions: { background: '#0b0b10' },
    },
    apple: {
      ...preset.apple,
      padding: 0.1,
      resizeOptions: { background: '#0b0b10' },
    },
  },
  images: ['public/favicon.svg'],
})
