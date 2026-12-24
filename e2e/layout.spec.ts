import { expect, test, type Page } from '@playwright/test'

// Simula um usuário logado sem Supabase real:
// sessão falsa no localStorage + toda chamada a exemplo.supabase.co interceptada.
const PASTA_SCREENSHOTS = process.env.E2E_SCREENSHOTS

function base64url(obj: object) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url')
}

const agora = Math.floor(Date.now() / 1000)
const usuario = {
  id: '00000000-0000-4000-8000-000000000001',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'leitora@exemplo.com',
  app_metadata: { provider: 'google', providers: ['google'] },
  user_metadata: { full_name: 'Ana Teste' },
  created_at: new Date().toISOString(),
}
const sessaoFalsa = {
  access_token: `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: usuario.id, exp: agora + 3600, role: 'authenticated' })}.assinatura`,
  refresh_token: 'refresh-falso',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: agora + 3600,
  user: usuario,
}

async function entrarComSessaoFalsa(page: Page) {
  await page.route('https://exemplo.supabase.co/**', async (route) => {
    const url = route.request().url()
    if (url.includes('/auth/v1/logout')) return route.fulfill({ status: 204 })
    if (url.includes('/auth/v1/user')) return route.fulfill({ json: usuario })
    if (url.includes('/auth/v1/token')) return route.fulfill({ json: sessaoFalsa })
    // REST/Storage/Realtime: responde vazio
    return route.fulfill({ json: [] })
  })
  await page.addInitScript((sessao) => {
    if (!sessionStorage.getItem('e2e-sessao-injetada')) {
      localStorage.setItem('sb-exemplo-auth-token', JSON.stringify(sessao))
      sessionStorage.setItem('e2e-sessao-injetada', '1')
    }
  }, sessaoFalsa)
}

async function verificarAlvos(page: Page) {
  const pequenos = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('a, button')]
      .filter((el) => el.offsetParent !== null || getComputedStyle(el).position === 'fixed')
      .map((el) => ({ nome: el.getAttribute('aria-label') || el.textContent?.trim(), r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && (r.width < 44 || r.height < 44))
      .map(({ nome, r }) => `${nome}: ${Math.round(r.width)}x${Math.round(r.height)}`),
  )
  expect(pequenos, 'alvos de toque menores que 44px').toEqual([])
}

test.beforeEach(async ({ page }) => {
  await entrarComSessaoFalsa(page)
})

test('layout logado: navegação, alvos e sair', async ({ page }, info) => {
  const celular = info.project.name.includes('celular')
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Biblioteca' })).toBeVisible()
  await expect(page.getByText('Olá, Ana')).toBeVisible()

  const barraInferior = page.locator('nav.fixed[aria-label="Principal"]')
  const lateral = page.locator('aside')
  if (celular) {
    await expect(barraInferior).toBeVisible()
    await expect(lateral).toBeHidden()
  } else {
    await expect(lateral).toBeVisible()
    await expect(barraInferior).toBeHidden()
  }

  await verificarAlvos(page)

  if (celular) {
    // Conteúdo rolado até o fim não pode ficar atrás da barra inferior
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    const fimConteudo = await page.locator('main section').last().boundingBox()
    const barra = await barraInferior.boundingBox()
    expect(fimConteudo!.y + fimConteudo!.height).toBeLessThanOrEqual(barra!.y)
  }
  if (PASTA_SCREENSHOTS) await page.screenshot({ path: `${PASTA_SCREENSHOTS}/logado-biblioteca-${info.project.name}.png`, animations: 'disabled' })

  // Biblioteca → Grafo → Biblioteca
  const nav = celular ? barraInferior : lateral
  await nav.getByRole('link', { name: 'Grafo' }).click()
  await expect(page).toHaveURL(/\/grafo$/)
  await expect(page.getByRole('heading', { name: 'Grafo' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Grafo' })).toHaveAttribute('aria-current', 'page')
  await expect(nav.getByRole('link', { name: 'Biblioteca' })).not.toHaveAttribute('aria-current', 'page')
  await verificarAlvos(page)
  if (PASTA_SCREENSHOTS) await page.screenshot({ path: `${PASTA_SCREENSHOTS}/logado-grafo-${info.project.name}.png`, animations: 'disabled' })

  await nav.getByRole('link', { name: 'Biblioteca' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: 'Biblioteca' })).toBeVisible()

  // Sair volta para o login
  await page.getByRole('button', { name: 'Sair' }).click()
  await expect(page).toHaveURL(/\/entrar$/)
  await expect(page.getByRole('heading', { name: 'Trama' })).toBeVisible()
})
