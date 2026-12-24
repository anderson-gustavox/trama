import { defineConfig, devices } from '@playwright/test'

// Dois servidores:
// - 4173: build normal (sem .env). Testa a tela de login e o manifest.
// - 4174: build com Supabase FALSO (exemplo.supabase.co). Testa o layout logado com
//   uma sessão injetada no localStorage e a rede do Supabase interceptada (e2e/layout.spec.ts).
const SUPABASE_FALSO = {
  VITE_SUPABASE_URL: 'https://exemplo.supabase.co',
  VITE_SUPABASE_ANON_KEY: 'chave-anon-falsa-para-e2e',
  // expõe window.__tramaE2E (db, salvar, sincronizarAgora) para o e2e/sync.spec.ts
  VITE_E2E: '1',
}

export default defineConfig({
  testDir: 'e2e',
  webServer: [
    { command: 'npm run build && npx vite preview --port 4173 --strictPort --bypass-lock', port: 4173, reuseExistingServer: true },
    {
      command: 'npx vite build --outDir dist-e2e --emptyOutDir && npx vite preview --outDir dist-e2e --port 4174 --strictPort --bypass-lock',
      port: 4174,
      reuseExistingServer: true,
      env: SUPABASE_FALSO,
    },
  ],
  projects: [
    { name: 'celular', testIgnore: /(layout|livros|sync|notas|grafo|ligacoes|exportar)\.spec/, use: { ...devices['Pixel 7'], baseURL: 'http://localhost:4173' } },
    { name: 'pc', testIgnore: /(layout|livros|sync|notas|grafo|ligacoes|exportar)\.spec/, use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:4173' } },
    {
      name: 'logado-celular',
      testMatch: /(layout|livros|sync|notas|grafo|ligacoes|exportar)\.spec/,
      use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, baseURL: 'http://localhost:4174' },
    },
    {
      name: 'logado-pc',
      testMatch: /(layout|livros|sync|notas|grafo|ligacoes|exportar)\.spec/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, baseURL: 'http://localhost:4174' },
    },
  ],
})
