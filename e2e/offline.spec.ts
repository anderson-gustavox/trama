import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { entrarComSessaoFalsa } from './sessaoFalsa'

// Fase 5: o PWA funciona sem internet depois da primeira visita (precache + navigateFallback),
// com as capas já vistas (cache 'capas'), criação de nota offline e o OCR em cache ('ocr').

const USER = '00000000-0000-4000-8000-000000000001'
const CAPA = 'https://covers.openlibrary.org/b/id/12345-M.jpg'

// PNG 2x3 px (capa de teste)
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAFklEQVR4nGNk+M/AwMDAxMDAwMDAAAAhLgIFTZq5WQAAAABJRU5ErkJggg==',
  'base64',
)

let offline = false

/** Sessão falsa + rede do Supabase recusada quando "offline" (page.route intercepta mesmo offline). */
async function preparar(context: BrowserContext, page: Page) {
  offline = false
  await entrarComSessaoFalsa(page)
  await page.route('https://exemplo.supabase.co/**', (r) => (offline ? r.abort('internetdisconnected') : r.fallback()))
  // A capa é pedida pelo service worker: só context.route enxerga essas requisições
  await context.route(CAPA, (r) => (offline ? r.abort('internetdisconnected') : r.fulfill({ body: PNG, contentType: 'image/png' })))
}

async function ficarOffline(context: BrowserContext, valor: boolean) {
  offline = valor
  await context.setOffline(valor)
}

/** Primeira visita: registra o service worker, espera o precache e recarrega já controlado. */
async function instalarPwa(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('navigation').first()).toBeVisible()
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
}

function criarLivroENota(page: Page) {
  return page.evaluate(async ([user, capa]) => {
    const t = (globalThis as any).__tramaE2E
    const livro = await t.salvar(t.db, 'books', user, {
      isbn_10: null, isbn_13: null, titulo: 'Livro Offline', autores: ['Fulana'], editora: null, total_paginas: 120,
      capa_url: capa, cor_principal: '#8b7cff', status: 'lendo', iniciado_em: null, terminado_em: null,
    })
    const nota = await t.salvar(t.db, 'notes', user, {
      book_id: livro.id, chapter_id: null, pagina: 9, trecho: 'Trecho guardado no aparelho', comentario: null, foto_path: null,
    })
    return { livro: livro.id as string, nota: nota.id as string }
  }, [USER, CAPA] as const)
}

const capaCarregada = (page: Page) => page.locator('img[alt="Capa de Livro Offline"]').first()
  .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)

test('depois da primeira visita, as telas e as capas abrem sem internet', async ({ context, page }) => {
  await preparar(context, page)
  await instalarPwa(page)
  const ids = await criarLivroENota(page)

  // online: vê a biblioteca (capa entra no cache 'capas'), o livro, a nota, o grafo e a conta
  await page.goto('/')
  await expect.poll(() => capaCarregada(page)).toBe(true)
  await expect.poll(() => page.evaluate(async (url) => !!(await (await caches.open('capas')).match(url)), CAPA)).toBe(true)

  await ficarOffline(context, true)
  const telas: [string, (p: Page) => Promise<void>][] = [
    ['/', async (p) => { await expect(p.getByRole('link', { name: /Livro Offline/ })).toBeVisible(); await expect.poll(() => capaCarregada(p)).toBe(true) }],
    [`/livro/${ids.livro}`, async (p) => { await expect(p.getByRole('heading', { name: 'Livro Offline' })).toBeVisible() }],
    [`/nota/${ids.nota}`, async (p) => { await expect(p.getByText('Trecho guardado no aparelho')).toBeVisible() }],
    ['/grafo', async (p) => { await expect(p.getByRole('heading', { name: 'Grafo', level: 1 })).toBeVisible(); await expect(p.locator('canvas').first()).toBeVisible() }],
    ['/conta', async (p) => { await expect(p.getByRole('heading', { name: 'Conta', level: 1 })).toBeVisible() }],
  ]
  for (const [rota, conferir] of telas) {
    await page.goto(rota) // navegação offline: index.html do precache (navigateFallback)
    await conferir(page)
  }
})

test('criar nota sem internet mostra "Salvo no aparelho"', async ({ context, page }) => {
  await preparar(context, page)
  await instalarPwa(page)
  const ids = await criarLivroENota(page)

  await ficarOffline(context, true)
  await page.goto(`/livro/${ids.livro}/nota/nova?modo=texto`)
  await page.getByLabel('Trecho do livro').fill('Escrito no modo avião')
  await page.getByRole('textbox', { name: 'Por que destaquei' }).click()
  await page.keyboard.type('Sem internet nenhuma')
  await page.getByRole('button', { name: 'Salvar nota' }).click()
  await expect(page).toHaveURL(/\/nota\/[0-9a-f-]{36}$/)
  await expect(page.getByText('Escrito no modo avião')).toBeVisible()
  // no celular o indicador fica no topo da biblioteca; no PC, na barra lateral
  await page.goto('/')
  await expect(page.getByText('Salvo no aparelho').filter({ visible: true }).first()).toBeVisible()
  const pendentes = await page.evaluate(() => (globalThis as any).__tramaE2E.db.fila_sync.count())
  expect(pendentes).toBeGreaterThan(0)
})

test('o OCR fica em cache e funciona de novo sem internet', async ({ context, page }) => {
  test.setTimeout(240_000)
  await preparar(context, page)
  await instalarPwa(page)
  const { livro } = await criarLivroENota(page)

  // imagem de um parágrafo, renderizada pelo próprio navegador
  const aux = await context.newPage()
  await aux.setViewportSize({ width: 900, height: 220 })
  await aux.setContent('<body style="margin:0;background:#fff"><p style="font:34px/1.5 Georgia,serif;color:#111;padding:40px 48px;margin:0">A memória guarda o que o tempo esquece.</p></body>')
  const png = await aux.screenshot({ type: 'png' })
  await aux.close()

  const lerFoto = async () => {
    await page.goto(`/livro/${livro}/nota/nova?modo=foto`)
    await page.getByLabel(/Tirar foto/).setInputFiles({ name: 'trecho.png', mimeType: 'image/png', buffer: png })
    await page.getByRole('button', { name: 'Inteira' }).click()
    await page.getByRole('button', { name: 'Extrair texto' }).click()
    await expect(page.getByLabel('Trecho do livro')).toHaveValue(/mem[óo]ria/i, { timeout: 150_000 })
  }

  await lerFoto() // 1º uso, online: baixa o motor e o português
  const emCache = await page.evaluate(async () => (await (await caches.open('ocr')).keys()).map((r) => new URL(r.url).pathname))
  expect(emCache.some((p) => p.includes('/tesseract/') && p.endsWith('worker.min.js'))).toBe(true)
  expect(emCache.some((p) => p.includes('/tesseract/core'))).toBe(true)

  await ficarOffline(context, true)
  await lerFoto() // 2º uso, sem internet
})
