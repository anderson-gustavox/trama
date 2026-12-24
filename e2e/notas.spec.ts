import { expect, test, type Page } from '@playwright/test'
import { entrarComSessaoFalsa } from './sessaoFalsa'

// Fase 3: "da foto à nota salva, com revisão do texto" e "notas agrupadas por capítulo".
// OCR real (Tesseract servido de /tesseract/), sem rede externa.

const USER = '00000000-0000-4000-8000-000000000001'
const FRASE = 'A leitura transforma o modo como enxergamos o mundo.'

test.beforeEach(async ({ page }) => {
  await entrarComSessaoFalsa(page)
  await page.route(/googleapis|openlibrary|brasilapi|amazon|wsrv\.nl/, (r) => r.fulfill({ status: 404, body: '' }))
})

function e2e<T>(page: Page, fn: (t: any, arg: any) => Promise<T>, arg?: unknown): Promise<T> {
  return page.evaluate(async ([codigo, arg]) => {
    const t = (globalThis as any).__tramaE2E
    // eslint-disable-next-line no-new-func
    return new Function('t', 'arg', `return (${codigo})(t, arg)`)(t, arg)
  }, [fn.toString(), arg] as const) as Promise<T>
}

async function criarLivro(page: Page): Promise<string> {
  await page.goto('/')
  await expect(page.getByRole('navigation').first()).toBeVisible()
  return e2e(page, async (t, user) => (await t.salvar(t.db, 'books', user, {
    isbn_10: null, isbn_13: null, titulo: 'Livro das Notas', autores: ['Fulana'], editora: null,
    total_paginas: 300, capa_url: null, cor_principal: null, status: 'lendo', iniciado_em: null, terminado_em: null,
  })).id, USER)
}

/** PNG de um parágrafo em português, renderizado pelo próprio navegador. */
async function fotoDoParagrafo(page: Page): Promise<Buffer> {
  const aux = await page.context().newPage()
  await aux.setViewportSize({ width: 900, height: 260 })
  await aux.setContent(`<body style="margin:0;background:#fff">
    <p style="font:32px/1.5 Georgia,serif;color:#111;padding:40px 48px;margin:0">${FRASE}</p></body>`)
  const png = await aux.screenshot({ type: 'png' })
  await aux.close()
  return png
}

const comentario = (page: Page) => page.getByRole('textbox', { name: 'Por que destaquei' })

test('da foto à nota salva, com revisão do texto e foto guardada', async ({ page }) => {
  test.setTimeout(180_000)
  const bookId = await criarLivro(page)
  const png = await fotoDoParagrafo(page)

  await page.goto(`/livro/${bookId}/nota/nova?modo=foto`)
  await page.getByLabel(/Tirar foto/).setInputFiles({ name: 'trecho.png', mimeType: 'image/png', buffer: png })

  // recorte: usa a foto inteira
  await expect(page.getByRole('region', { name: 'Recortar o trecho' })).toBeVisible()
  await page.getByRole('button', { name: 'Inteira' }).click()
  await page.getByRole('button', { name: 'Extrair texto' }).click()

  // OCR real: o texto extraído chega ao campo de revisão
  const trecho = page.getByLabel('Trecho do livro')
  await expect(trecho).toHaveValue(/leitura/i, { timeout: 150_000 })
  await expect(trecho).toHaveValue(/transforma/i)
  await expect(page.getByText('Revise e corrija o texto.')).toBeVisible()

  // revisão: corrige uma palavra
  const lido = await trecho.inputValue()
  const corrigido = lido.replace(/mundo/i, 'universo')
  expect(corrigido).not.toBe(lido)
  await trecho.fill(corrigido)

  await comentario(page).click()
  await page.keyboard.type('Me lembrou por que comecei a ler.')
  await page.getByLabel('Capítulo', { exact: true }).selectOption({ label: '＋ Novo capítulo…' })
  await page.getByLabel('Número do capítulo').fill('1')
  await page.getByLabel('Página').fill('42')
  await page.getByLabel(/Guardar a foto do trecho/).check()
  await page.getByRole('button', { name: 'Salvar nota' }).click()

  await expect(page).toHaveURL(/\/nota\/[0-9a-f-]{36}$/, { timeout: 15_000 })
  const noteId = page.url().split('/nota/')[1]!

  // guardar a foto: registro local pendente de envio e foto_path no padrão
  const salvo = await e2e(page, async (t, id) => {
    const nota = await t.db.notes.get(id)
    const foto = nota?.foto_path ? await t.db.fotos.get(nota.foto_path) : null
    return { nota, foto: foto ? { enviada: foto.enviada, tipo: foto.blob.type, tamanho: foto.blob.size } : null }
  }, noteId)
  expect(salvo.nota.foto_path).toBe(`${USER}/${noteId}.webp`)
  expect(salvo.nota.pagina).toBe(42)
  expect(salvo.nota.trecho).toContain('universo')
  // enviada 0 até a sincronização; o servidor falso desta suíte não aceita uploads
  expect(salvo.foto).toMatchObject({ enviada: 0, tipo: 'image/webp' })
  expect(salvo.foto!.tamanho).toBeGreaterThan(0)

  // na página do livro: sob "Capítulo 1", trecho separado do comentário
  await page.goto(`/livro/${bookId}`)
  const grupo = page.getByRole('region', { name: /^Capítulo 1/ })
  await expect(grupo).toBeVisible()
  await expect(grupo.locator('blockquote')).toContainText('universo')
  await expect(grupo.locator('blockquote')).not.toContainText('Me lembrou')
  await expect(grupo.locator('p', { hasText: 'Me lembrou por que comecei a ler.' })).toBeVisible()
})

test('notas aparecem agrupadas por capítulo, com "Sem capítulo" no fim', async ({ page }) => {
  const bookId = await criarLivro(page)
  // Capítulo 1 e uma nota nele (pelo mesmo caminho da interface: salvar)
  await e2e(page, async (t, { user, bookId }) => {
    const cap = await t.salvar(t.db, 'chapters', user, { book_id: bookId, numero: 1, titulo: null, ordem: 1 })
    await t.salvar(t.db, 'notes', user, { book_id: bookId, chapter_id: cap.id, pagina: 5, trecho: 'Trecho do primeiro', comentario: 'Nota 1', foto_path: null })
  }, { user: USER, bookId })

  // nota por texto em um capítulo novo (2)
  await page.goto(`/livro/${bookId}/nota/nova?modo=texto`)
  await page.getByLabel('Trecho do livro').fill('Trecho do segundo capítulo')
  await comentario(page).click()
  await page.keyboard.type('Nota 2')
  await page.getByLabel('Capítulo', { exact: true }).selectOption({ label: '＋ Novo capítulo…' })
  await page.getByLabel('Número do capítulo').fill('2')
  await page.getByRole('button', { name: 'Salvar nota' }).click()
  await expect(page).toHaveURL(/\/nota\/[0-9a-f-]{36}$/)

  // nota sem capítulo
  await page.goto(`/livro/${bookId}/nota/nova?modo=texto`)
  await comentario(page).click()
  await page.keyboard.type('Nota solta')
  await page.getByRole('button', { name: 'Salvar nota' }).click()
  await expect(page).toHaveURL(/\/nota\/[0-9a-f-]{36}$/)

  await page.goto(`/livro/${bookId}`)
  const titulos = page.locator('section[aria-labelledby^="cap-"] h3')
  await expect(titulos).toHaveCount(3)
  const textos = (await titulos.allInnerTexts()).map((t) => t.replace(/\s*\d+ notas?$/, '').trim())
  expect(textos).toEqual(['Capítulo 1', 'Capítulo 2', 'Sem capítulo'])
  await expect(page.getByRole('region', { name: /^Capítulo 2/ })).toContainText('Trecho do segundo capítulo')
  await expect(page.getByRole('region', { name: /^Sem capítulo/ })).toContainText('Nota solta')
})
