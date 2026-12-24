import { expect, test, type Page } from '@playwright/test'
import { entrarComSessaoFalsa } from './sessaoFalsa'

// Simula um usuário logado sem Supabase real:
// sessão falsa no localStorage + toda chamada a exemplo.supabase.co interceptada.
const PASTA_SCREENSHOTS = process.env.E2E_SCREENSHOTS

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

// Fase 5: título por rota, limite de erro por tela e mensagens amigáveis
test('títulos de página por rota', async ({ page }) => {
  for (const [url, titulo] of [['/', 'Biblioteca · Trama'], ['/grafo', 'Grafo · Trama'], ['/adicionar/livro', 'Novo livro · Trama'], ['/conta', 'Conta e exportação · Trama']] as const) {
    await page.goto(url)
    await expect(page).toHaveTitle(titulo)
  }
})

test('erro numa tela mostra "Algo deu errado" com Tentar de novo e Voltar', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Biblioteca' })).toBeVisible()
  const notaId = await page.evaluate(async () => {
    const t = (globalThis as any).__tramaE2E
    const user = '00000000-0000-4000-8000-000000000001'
    const livro = await t.salvar(t.db, 'books', user, {
      isbn_10: null, isbn_13: null, titulo: 'Livro Quebrado', autores: [], editora: null, total_paginas: 10,
      capa_url: null, cor_principal: null, status: 'lendo', iniciado_em: null, terminado_em: null,
    })
    // Dado corrompido de propósito: um objeto onde a tela espera texto
    const nota = await t.salvar(t.db, 'notes', user, { book_id: livro.id, chapter_id: null, pagina: 1, trecho: { quebrado: true }, comentario: null, foto_path: null })
    return nota.id as string
  })
  page.on('pageerror', () => { /* esperado */ })
  await page.goto(`/nota/${notaId}`)
  await expect(page.getByRole('heading', { name: 'Algo deu errado' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Algo deu errado' })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible()
  // A navegação continua funcionando fora da tela com erro
  await expect(page.getByRole('navigation', { name: 'Principal' }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Voltar' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: 'Biblioteca' })).toBeVisible()
})

test('sem internet, a busca de livro sugere o cadastro à mão', async ({ page, context }) => {
  await page.goto('/adicionar/livro')
  await page.getByRole('tab', { name: 'ISBN' }).click()
  await context.setOffline(true)
  await page.getByLabel('ISBN (10 ou 13 dígitos)').fill('9788535914849')
  await page.getByRole('button', { name: 'Buscar' }).click()
  await expect(page.getByText(/Sem internet no momento/)).toBeVisible()
  await expect(page.getByLabel('Título')).toBeVisible()
  await context.setOffline(false)
})
