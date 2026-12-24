import { expect, test, type Page } from '@playwright/test'
import { entrarComSessaoFalsa } from './sessaoFalsa'

// Fase 4: grafo (pontos com a cor do livro, prévia no 1º toque, abre no 2º, filtro)
// e desempenho com 500 notas / ~800 ligações (dados sintéticos: /grafo?teste=500).

const USER = '00000000-0000-4000-8000-000000000001'

test.beforeEach(async ({ page }) => {
  await entrarComSessaoFalsa(page)
})

interface PontoTela { id: string; ref: string; tipo: string; x: number; y: number }
/** O force-graph descobre o ponto sob o ponteiro no pointermove; depois o clique usa esse ponto. */
async function tocarPonto(page: Page, p: PontoTela) {
  await page.mouse.move(p.x - 2, p.y - 2)
  await page.mouse.move(p.x, p.y)
  await page.waitForTimeout(150)
  await page.mouse.down()
  await page.waitForTimeout(50)
  await page.mouse.up()
}

/** Pontos em coordenadas da página (graph2ScreenCoords é relativo ao canvas). */
async function pontos(page: Page): Promise<PontoTela[]> {
  const caixa = (await page.locator('canvas').first().boundingBox())!
  const nos = (await page.evaluate(() => (globalThis as any).__grafoE2E?.nos() ?? [])) as PontoTela[]
  return nos.map((n) => ({ ...n, x: n.x + caixa.x, y: n.y + caixa.y }))
}

async function criarDados(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('navigation').first()).toBeVisible()
  return page.evaluate(async (user) => {
    const t = (globalThis as any).__tramaE2E
    const livro = (titulo: string, cor: string | null) => t.salvar(t.db, 'books', user, {
      isbn_10: null, isbn_13: null, titulo, autores: ['Fulana'], editora: null, total_paginas: 100,
      capa_url: null, cor_principal: cor, status: 'lendo', iniciado_em: null, terminado_em: null,
    })
    const a = await livro('Livro Azul', '#38bdf8')
    const b = await livro('Livro Rosa', '#ff6ca8')
    const nota = (book_id: string, trecho: string) => t.salvar(t.db, 'notes', user, { book_id, chapter_id: null, pagina: 7, trecho, comentario: null, foto_path: null })
    const n1 = await nota(a.id, 'Primeira ideia do azul')
    const n2 = await nota(a.id, 'Segunda ideia do azul')
    const n3 = await nota(b.id, 'Ideia do rosa')
    const lig = (o: string, book: string, n: string) => t.salvar(t.db, 'note_links', user, { origem_note_id: o, destino_book_id: book, destino_chapter_id: null, destino_note_id: n })
    await lig(n1.id, a.id, n2.id)
    await lig(n1.id, b.id, n3.id)
    return { a: a.id, b: b.id, n1: n1.id, n2: n2.id, n3: n3.id }
  }, USER)
}

test('mostra as notas, prévia no primeiro toque e abre no segundo', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }) // layout estático: posições previsíveis
  const ids = await criarDados(page)
  await page.goto('/grafo')
  await expect(page.getByText('Grafo com 3 pontos e 2 ligações', { exact: false })).toBeAttached()
  await expect(page.locator('canvas').first()).toBeVisible()
  await expect.poll(() => page.evaluate(() => (globalThis as any).__grafoE2E?.parado())).toBe(true)

  // o zoomToFit do fim da simulação aplica a transformação no quadro seguinte: espera estabilizar
  let antes = ''
  await expect.poll(async () => {
    const agora = JSON.stringify(await pontos(page))
    const estavel = agora === antes
    antes = agora
    return estavel
  }, { intervals: [300] }).toBe(true)
  const alvo = (await pontos(page)).find((p) => p.ref === ids.n3)!
  const previa = page.getByRole('dialog', { name: 'Prévia da nota' })
  // logo depois do layout o canvas pode ainda não ter a área de toque desenhada: repete o 1º toque
  await expect(async () => {
    if (!(await previa.isVisible())) await tocarPonto(page, alvo)
    await expect(previa).toContainText('Ideia do rosa', { timeout: 1000 })
  }).toPass({ timeout: 10_000 })
  await expect(previa).toContainText('Livro Rosa')
  // segundo toque no mesmo ponto abre a nota (o ponto foi centralizado: relê a posição)
  await expect(async () => {
    const agora = (await pontos(page)).find((p) => p.ref === ids.n3)!
    await tocarPonto(page, agora)
    await expect(page).toHaveURL(new RegExp(`/nota/${ids.n3}$`), { timeout: 1000 })
  }).toPass({ timeout: 10_000 })
})

test('filtro por livro e modo de um livro só', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await criarDados(page)
  await page.goto('/grafo')
  await expect(page.getByText('Grafo com 3 pontos', { exact: false })).toBeAttached()

  await page.getByRole('group', { name: 'Filtrar por livro' }).getByRole('button', { name: 'Livro Rosa' }).click()
  await expect(page.getByText('Grafo com 2 pontos e 1 ligações', { exact: false })).toBeAttached()

  await page.getByLabel('Mostrar').selectOption({ label: 'Livro Rosa' })
  await expect(page.getByText('Grafo com 1 pontos e 0 ligações', { exact: false })).toBeAttached()
})

test('desempenho: 500 notas e ~800 ligações continuam fluidas', async ({ page }, info) => {
  await page.goto('/')
  await expect(page.getByRole('navigation').first()).toBeVisible()
  await page.goto('/grafo?teste=500')
  await expect(page.getByText('Grafo com 500 pontos', { exact: false })).toBeAttached({ timeout: 15_000 })
  await expect(page.locator('canvas').first()).toBeVisible()

  // mede quadros durante a simulação (a parte mais pesada) e durante zoom/arrasto
  const medir = (ms: number) => page.evaluate((ms) => new Promise<{ fps: number; p95: number; max: number }>((ok) => {
    const tempos: number[] = []
    let ultimo = performance.now()
    const fim = ultimo + ms
    const passo = (t: number) => {
      tempos.push(t - ultimo); ultimo = t
      if (t < fim) requestAnimationFrame(passo)
      else {
        const ord = [...tempos].sort((a, b) => a - b)
        ok({ fps: Math.round((tempos.length / ms) * 1000), p95: Math.round(ord[Math.floor(ord.length * 0.95)]!), max: Math.round(ord[ord.length - 1]!) })
      }
    }
    requestAnimationFrame(passo)
  }), ms)

  const simulacao = await medir(3000)
  const caixa = (await page.locator('canvas').first().boundingBox())!
  const cx = caixa.x + caixa.width / 2, cy = caixa.y + caixa.height / 2
  const durante = medir(2000)
  for (let i = 0; i < 10; i++) {
    await page.mouse.move(cx, cy)
    await page.mouse.wheel(0, i % 2 ? 300 : -300)
  }
  await page.mouse.move(cx - 100, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 100, cy + 50, { steps: 20 })
  await page.mouse.up()
  const interacao = await durante

  const linhas = await page.evaluate(() => (globalThis as any).__grafoE2E.linhas)
  info.annotations.push({ type: 'desempenho', description: `500 notas, ${linhas} ligações — simulação: ${simulacao.fps} fps (p95 ${simulacao.p95} ms); zoom/arrasto: ${interacao.fps} fps (p95 ${interacao.p95} ms)` })
  console.log(`[grafo ${info.project.name}] simulação ${JSON.stringify(simulacao)} interação ${JSON.stringify(interacao)}`)
  expect(linhas).toBeGreaterThan(700)
  expect(simulacao.fps).toBeGreaterThanOrEqual(30)
  expect(interacao.fps).toBeGreaterThanOrEqual(30)
  // Isolado, este teste dá ~60 fps e p95 de 17 ms; a margem cobre a CPU dividida com outros workers.
  expect(simulacao.p95).toBeLessThan(70)
})
