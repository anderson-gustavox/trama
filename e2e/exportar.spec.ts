import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { entrarComSessaoFalsa } from './sessaoFalsa'
import { lerZip } from '../src/exportar/zip'

// Fase 5: "exportação contém todos os dados".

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

test('exporta JSON com todos os dados e Markdown por livro', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('navigation').first()).toBeVisible()
  const ids = await e2e(page, async (t, user) => {
    const base = { isbn_10: null, isbn_13: null, autores: ['Autora'], editora: null, total_paginas: 100, capa_url: null, cor_principal: null, status: 'lendo', iniciado_em: null, terminado_em: null }
    const a = await t.salvar(t.db, 'books', user, { ...base, titulo: 'Livro: "Um"?' })
    const b = await t.salvar(t.db, 'books', user, { ...base, titulo: 'Livro Dois' })
    const cap = await t.salvar(t.db, 'chapters', user, { book_id: a.id, numero: 1, titulo: 'Início', ordem: 1 })
    const nb = await t.salvar(t.db, 'notes', user, { book_id: b.id, chapter_id: null, pagina: 5, trecho: 'Trecho do dois', comentario: null, foto_path: null })
    const na = await t.salvar(t.db, 'notes', user, { book_id: a.id, chapter_id: cap.id, pagina: 2, trecho: 'Trecho do um', comentario: `Liga [[nota:${nb.id}]]`, foto_path: null })
    const x = await t.salvar(t.db, 'notes', user, { book_id: a.id, chapter_id: null, pagina: 9, trecho: 'excluída', comentario: null, foto_path: null })
    await t.excluir(t.db, 'notes', x.id)
    await t.salvar(t.db, 'reading_logs', user, { book_id: a.id, data: '2026-12-20', pagina_inicial: null, pagina_final: 30 })
    await t.salvar(t.db, 'note_links', user, { origem_note_id: na.id, destino_book_id: b.id, destino_chapter_id: null, destino_note_id: nb.id })
    const contar = async (n: string) => t.db.table(n).count()
    return {
      na: na.id, nb: nb.id, x: x.id,
      contagem: Object.fromEntries(await Promise.all(['books', 'chapters', 'reading_logs', 'notes', 'note_links', 'note_conflicts'].map(async (n) => [n, await contar(n)]))),
    }
  }, USER)

  await page.goto('/conta')
  await expect(page.getByRole('heading', { name: 'Conta' })).toBeVisible()
  await expect(page.getByRole('main').getByText('leitora@exemplo.com')).toBeVisible()
  await expect(page.getByRole('main').getByRole('button', { name: 'Sair' })).toBeVisible()

  // JSON
  const [dJson] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar tudo (JSON)' }).click()])
  expect(dJson.suggestedFilename()).toMatch(/^trama-\d{4}-\d{2}-\d{2}\.json$/)
  const json = JSON.parse(readFileSync((await dJson.path())!, 'utf8'))
  expect(json.formato).toBe('trama-exportacao')
  expect(json.contagem).toEqual(ids.contagem)
  for (const [tabela, n] of Object.entries(ids.contagem)) expect(json.tabelas[tabela]).toHaveLength(n as number)
  expect(json.tabelas.notes.find((n: any) => n.id === ids.x).excluido).toBe(true)
  expect(json.tabelas.notes.find((n: any) => n.id === ids.na).comentario).toBe(`Liga [[nota:${ids.nb}]]`)
  expect(json.tabelas.note_links[0].destino_note_id).toBe(ids.nb)

  // Markdown (.zip)
  const [dMd] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar notas (Markdown)' }).click()])
  expect(dMd.suggestedFilename()).toMatch(/^trama-notas-\d{4}-\d{2}-\d{2}\.zip$/)
  const arquivos = lerZip(new Uint8Array(readFileSync((await dMd.path())!)))
  expect(arquivos.map((a) => a.nome).sort()).toEqual(['Trama/Livro Dois.md', 'Trama/Livro Um.md'])
  const um = arquivos.find((a) => a.nome === 'Trama/Livro Um.md')!.texto
  expect(um).toContain('## Capítulo 1 · Início')
  expect(um).toContain('> Trecho do um')
  expect(um).toMatch(/Liga \[\[Livro Dois#\^nota-[0-9a-f]{8}\|Livro Dois › Trecho do dois\]\]/)
  expect(um).not.toContain('excluída')
  await expect(page.getByRole('status').filter({ hasText: 'Obsidian' })).toBeVisible()
})
