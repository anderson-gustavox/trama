import { expect, test, type Page } from '@playwright/test'
import { entrarComSessaoFalsa } from './sessaoFalsa'

// Fase 4: "`[[` liga notas do mesmo livro e de livros diferentes" e "'Citada em' aparece na nota de destino".

const USER = '00000000-0000-4000-8000-000000000001'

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

interface Cenario { livroA: string; livroB: string; destinoA: string; destinoB: string }

async function prepararCenario(page: Page): Promise<Cenario> {
  await page.goto('/')
  await expect(page.getByRole('navigation').first()).toBeVisible()
  return e2e(page, async (t, user) => {
    const livro = (titulo: string) => t.salvar(t.db, 'books', user, {
      isbn_10: null, isbn_13: null, titulo, autores: ['Autora'], editora: null, total_paginas: 200,
      capa_url: null, cor_principal: null, status: 'lendo', iniciado_em: null, terminado_em: null,
    })
    const a = await livro('Ensaio sobre a Cegueira')
    const b = await livro('Memórias Póstumas')
    const nota = (book_id: string, trecho: string) => t.salvar(t.db, 'notes', user, {
      book_id, chapter_id: null, pagina: 10, trecho, comentario: null, foto_path: null,
    })
    const destinoA = await nota(a.id, 'A cegueira também é isto, viver num mundo onde se tenha acabado a esperança.')
    const destinoB = await nota(b.id, 'Não tive filhos, não transmiti a nenhuma criatura o legado da nossa miséria.')
    return { livroA: a.id, livroB: b.id, destinoA: destinoA.id, destinoB: destinoB.id }
  }, USER)
}

const editor = (page: Page) => page.getByRole('textbox', { name: 'Por que destaquei' })
const menu = (page: Page) => page.getByRole('listbox')

test('[[ liga a nota do mesmo livro e de outro livro; "Citada em" aparece nos destinos', async ({ page }) => {
  const c = await prepararCenario(page)

  await page.goto(`/livro/${c.livroA}/nota/nova?modo=texto`)
  await page.getByLabel('Trecho do livro').fill('O pior cego é o que não quer ver.')
  await editor(page).click()
  await page.keyboard.type('Conversa com ')

  // 1) mesmo livro: [[ → livro (por toque/clique) → nota
  await page.keyboard.type('[[')
  await expect(menu(page)).toBeVisible()
  await expect(menu(page).getByRole('option', { name: /Ensaio sobre a Cegueira/ })).toBeVisible()
  await expect(menu(page).getByRole('option', { name: /Memórias Póstumas/ })).toBeVisible()
  await menu(page).getByRole('option', { name: /Ensaio sobre a Cegueira/ }).click()
  await expect(menu(page).getByRole('option', { name: /Livro inteiro/ })).toBeVisible()
  await menu(page).getByRole('option', { name: /acabado a esperança/ }).click()
  await expect(menu(page)).toBeHidden()

  // 2) outro livro, só pelo teclado: [[ memó → Enter (livro) → filtra "filhos" → Enter (nota)
  await page.keyboard.type('e com [[memó')
  await expect(menu(page).getByRole('option', { name: /Memórias Póstumas/ })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(menu(page).getByRole('option', { name: /Livro inteiro/ })).toBeVisible()
  await page.keyboard.type('filhos')
  await expect(menu(page).getByRole('option')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await expect(menu(page)).toBeHidden()

  // chips com o título atual no editor
  await expect(editor(page).locator('[data-ligacao]')).toHaveCount(2)
  await expect(editor(page).locator(`[data-ligacao="nota:${c.destinoB}"]`)).toContainText('Memórias Póstumas')

  // alvos do menu ≥ 44px (abre de novo e mede)
  await page.keyboard.type(' [[')
  const alturas = await menu(page).getByRole('option').evaluateAll((els) => els.map((e) => e.querySelector('button')!.getBoundingClientRect().height))
  expect(Math.min(...alturas)).toBeGreaterThanOrEqual(44)
  await page.keyboard.press('Escape')
  await expect(menu(page)).toBeHidden()
  await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace')

  await page.getByRole('button', { name: 'Salvar nota' }).click()
  await page.waitForURL(/\/nota\/[0-9a-f-]{36}$/)
  const origem = page.url().split('/').pop()!

  // Markdown guarda só os IDs
  const salvo = await e2e(page, async (t, id) => {
    const n = await t.db.notes.get(id)
    const links = (await t.db.note_links.where('origem_note_id').equals(id).toArray()).filter((l: any) => !l.deleted_at)
    return { comentario: n.comentario, destinos: links.map((l: any) => l.destino_note_id).sort() }
  }, origem)
  expect(salvo.comentario).toBe(`Conversa com [[nota:${c.destinoA}]] e com [[nota:${c.destinoB}]]`)
  expect(salvo.destinos).toEqual([c.destinoA, c.destinoB].sort())

  // Na leitura, os tokens viram links com o título
  const linkB = page.getByRole('link', { name: /Memórias Póstumas/ })
  await expect(linkB).toBeVisible()

  // 3) "Citada em" na nota de outro livro (seguindo o link) e na do mesmo livro
  await linkB.click()
  await page.waitForURL(new RegExp(`/nota/${c.destinoB}$`))
  const citadaB = page.getByRole('region', { name: /Citada em/ })
  await expect(citadaB).toBeVisible()
  await expect(citadaB).toContainText('O pior cego')

  await page.goto(`/nota/${c.destinoA}`)
  await expect(page.getByRole('region', { name: /Citada em/ })).toContainText('O pior cego')

  // Renomear o alvo não quebra: o rótulo acompanha (ligação por ID)
  await e2e(page, async (t, arg) => {
    const l = await t.db.books.get(arg.livroB)
    await t.salvar(t.db, 'books', arg.user, { ...l, titulo: 'Brás Cubas' })
  }, { livroB: c.livroB, user: USER })
  await page.goto(`/nota/${origem}`)
  await expect(page.getByRole('link', { name: /Brás Cubas/ })).toBeVisible()

  // Prévia na página do livro mostra o título, não o token
  await page.goto(`/livro/${c.livroA}`)
  await expect(page.getByText(/Conversa com ↗ /)).toBeVisible()
  await expect(page.getByText(/\[\[nota:/)).toHaveCount(0)
})
