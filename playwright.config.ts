import { defineConfig, devices } from '@playwright/test'

// Dois servidores:
// - publico (padrão 4173): build sem .env. Testa a tela de login e o manifest.
// - logado (padrão 4174): build com Supabase FALSO (exemplo.supabase.co). Testa o app logado com
//   uma sessão injetada no localStorage e a rede do Supabase interceptada.
//
// Várias execuções ao mesmo tempo (ex.: dois agentes): cada uma usa sua porta e sua pasta.
//   E2E_PORTA=4273 E2E_ID=b npx playwright test
// E2E_PORTA define a porta do servidor público (o logado usa a seguinte) e E2E_ID o sufixo das
// pastas de build. Os builds usam --bypass-lock para não esperar o lock do Vite de outro processo.
const PORTA = Number(process.env.E2E_PORTA ?? 4173)
const SUFIXO = process.env.E2E_ID ? `-${process.env.E2E_ID}` : ''
const PORTA_LOGADO = PORTA + 1
const DIR_PUBLICO = `dist-e2e-publico${SUFIXO}`
const DIR_LOGADO = `dist-e2e${SUFIXO}`

const SUPABASE_FALSO = {
  VITE_SUPABASE_URL: 'https://exemplo.supabase.co',
  VITE_SUPABASE_ANON_KEY: 'chave-anon-falsa-para-e2e',
  // expõe window.__tramaE2E (db, salvar, sincronizarAgora) para os testes logados
  VITE_E2E: '1',
}
// O build público não pode herdar um .env real
const SEM_SUPABASE = { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' }

const servir = (dir: string, porta: number) =>
  `npx vite build --outDir ${dir} --emptyOutDir --bypass-lock && npx vite preview --outDir ${dir} --port ${porta} --strictPort --bypass-lock`

export default defineConfig({
  testDir: 'e2e',
  webServer: [
    { command: servir(DIR_PUBLICO, PORTA), port: PORTA, reuseExistingServer: true, env: SEM_SUPABASE },
    { command: servir(DIR_LOGADO, PORTA_LOGADO), port: PORTA_LOGADO, reuseExistingServer: true, env: SUPABASE_FALSO },
  ],
  projects: [
    { name: 'celular', testIgnore: /(layout|livros|sync|notas|grafo|ligacoes|exportar|offline|login-codigo)\.spec/, use: { ...devices['Pixel 7'], baseURL: `http://localhost:${PORTA}` } },
    { name: 'pc', testIgnore: /(layout|livros|sync|notas|grafo|ligacoes|exportar|offline|login-codigo)\.spec/, use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PORTA}` } },
    {
      name: 'logado-celular',
      testMatch: /(layout|livros|sync|notas|grafo|ligacoes|exportar|offline|login-codigo)\.spec/,
      use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, baseURL: `http://localhost:${PORTA_LOGADO}` },
    },
    {
      name: 'logado-pc',
      testMatch: /(layout|livros|sync|notas|grafo|ligacoes|exportar|offline|login-codigo)\.spec/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, baseURL: `http://localhost:${PORTA_LOGADO}` },
    },
  ],
})
