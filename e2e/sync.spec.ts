import { expect, test, type Browser, type BrowserContext, type Page, type Route } from '@playwright/test'
import { entrarComSessaoFalsa } from './sessaoFalsa'

// Fase 2: dois "aparelhos" (dois contexts do navegador) e um servidor Supabase
// falso em memória, compartilhado. Critérios:
//  1. Uma nota criada sem internet aparece no PC depois que a conexão volta.
//  2. Edição nos dois aparelhos não apaga texto (a perdedora fica em ConflitosNota).

const USER = '00000000-0000-4000-8000-000000000001'
type Linha = Record<string, unknown> & { id: string; updated_at: string; sincronizado_em: string }

/** Mínimo de PostgREST + RPC sync_upsert + Storage que src/sync/supabaseRemoto.ts usa. */
class ServidorMemoria {
  tabelas = new Map<string, Map<string, Linha>>()
  fotos = new Set<string>()
  private tique = 0

  tabela(nome: string) {
    let t = this.tabelas.get(nome)
    if (!t) { t = new Map(); this.tabelas.set(nome, t) }
    return t
  }

  /** Relógio do servidor no formato do Postgres (microssegundos, +00:00). */
  private agora() {
    this.tique++
    const ms = Date.now()
    const micro = String(this.tique % 1000).padStart(3, '0')
    return new Date(ms).toISOString().replace('Z', `${micro}+00:00`)
  }

  private upsert(tabela: string, registros: Linha[]) {
    const t = this.tabela(tabela)
    if (tabela === 'books') {
      for (const r of registros) {
        const outro = !r.deleted_at && r.isbn_13 && [...t.values()].find((x) => x.id !== r.id && x.isbn_13 === r.isbn_13 && !x.deleted_at)
        if (outro) return null // 23505: índice único parcial (user_id, isbn_13)
      }
    }
    return registros.map((r) => {
      const atual = t.get(r.id)
      const novo = Date.parse(r.updated_at)
      if (!atual || novo > Date.parse(atual.updated_at)) {
        t.set(r.id, { ...r, user_id: atual?.user_id ?? r.user_id ?? USER, created_at: atual?.created_at ?? r.created_at, sincronizado_em: this.agora() })
        return { id: r.id, aceito: true, versao_servidor: null }
      }
      if (novo === Date.parse(atual.updated_at)) return { id: r.id, aceito: true, versao_servidor: null }
      return { id: r.id, aceito: false, versao_servidor: atual }
    })
  }

  private select(tabela: string, q: URLSearchParams) {
    let linhas = [...this.tabela(tabela).values()]
    const gte = q.get('sincronizado_em')
    if (gte?.startsWith('gte.')) {
      const limite = gte.slice(4)
      linhas = linhas.filter((l) => this.micros(l.sincronizado_em) >= this.micros(limite))
    }
    const ids = q.get('id')
    if (ids?.startsWith('in.(')) {
      const lista = ids.slice(4, -1).split(',').map((s) => s.replace(/"/g, ''))
      linhas = linhas.filter((l) => lista.includes(l.id))
    }
    for (const [campo, valor] of q) {
      if (['select', 'order', 'limit', 'sincronizado_em', 'id'].includes(campo)) continue
      if (valor === 'is.null') linhas = linhas.filter((l) => l[campo] == null)
      else if (valor.startsWith('eq.')) linhas = linhas.filter((l) => String(l[campo]) === valor.slice(3))
    }
    linhas.sort((a, b) => this.micros(a.sincronizado_em) - this.micros(b.sincronizado_em) || a.id.localeCompare(b.id))
    const lim = Number(q.get('limit') ?? 1000)
    return linhas.slice(0, lim)
  }

  private micros(s: string) {
    const frac = (/\.(\d+)/.exec(s)?.[1] ?? '').padEnd(6, '0').slice(0, 6)
    return Math.floor(Date.parse(s) / 1000) * 1_000_000 + Number(frac)
  }

  async atender(route: Route) {
    const req = route.request()
    const url = new URL(req.url())
    const caminho = url.pathname
    if (caminho === '/rest/v1/rpc/sync_upsert' && req.method() === 'POST') {
      const { tabela, registros } = req.postDataJSON() as { tabela: string; registros: Linha[] }
      const r = this.upsert(tabela, registros)
      if (!r) return route.fulfill({ status: 409, json: { code: '23505', message: 'duplicate key value violates unique constraint "books_user_isbn13_unico"', details: null, hint: null } })
      return route.fulfill({ json: r })
    }
    const rest = /^\/rest\/v1\/(\w+)$/.exec(caminho)
    if (rest && req.method() === 'GET') return route.fulfill({ json: this.select(rest[1]!, url.searchParams) })
    if (caminho.startsWith('/storage/v1/object/fotos-notas/') && req.method() === 'POST') {
      const path = decodeURIComponent(caminho.replace('/storage/v1/object/fotos-notas/', ''))
      this.fotos.add(path)
      return route.fulfill({ json: { Key: `fotos-notas/${path}`, Id: path } })
    }
    return route.fallback() // auth etc.: sessaoFalsa.ts
  }
}

interface Aparelho { ctx: BrowserContext; page: Page; offline: boolean }

/**
 * page.route intercepta mesmo com o context offline, então o "servidor" também
 * recusa as requisições do aparelho desconectado (como a rede real faria).
 */
async function definirOffline(ap: Aparelho, offline: boolean) {
  ap.offline = offline
  await ap.ctx.setOffline(offline)
}

async function abrirAparelho(browser: Browser, baseURL: string, srv: ServidorMemoria): Promise<Aparelho> {
  const ctx = await browser.newContext({ baseURL })
  const page = await ctx.newPage()
  const ap: Aparelho = { ctx, page, offline: false }
  await entrarComSessaoFalsa(page)
  // registrado depois = roda antes do handler da sessão falsa
  await page.route('https://exemplo.supabase.co/**', (r) =>
    ap.offline ? r.abort('internetdisconnected') : srv.atender(r))
  await page.goto('/')
  await expect(page.getByRole('navigation').first()).toBeVisible()
  return ap
}

/** Grava pelo mesmo caminho da interface (salvar → Dexie + fila). */
function salvarNaPagina(page: Page, tabela: string, dados: Record<string, unknown>) {
  return page.evaluate(async ([tabela, dados, user]) => {
    const t = (globalThis as any).__tramaE2E
    const r = await t.salvar(t.db, tabela, user, dados)
    return r as { id: string; updated_at: string }
  }, [tabela, dados, USER] as const)
}

const sincronizar = (page: Page) => page.evaluate(() => (globalThis as any).__tramaE2E.sincronizarAgora())
const lerNota = (page: Page, id: string) =>
  page.evaluate((id) => (globalThis as any).__tramaE2E.db.notes.get(id), id) as Promise<Record<string, unknown> | undefined>

const livro = {
  isbn_10: null, isbn_13: null, titulo: 'Livro da Sync', autores: ['Fulana'], editora: null, total_paginas: 200,
  capa_url: null, cor_principal: null, status: 'lendo', iniciado_em: null, terminado_em: null,
}
const nota = (book_id: string, comentario: string) => ({
  book_id, chapter_id: null, pagina: 12, trecho: 'Um trecho marcante.', comentario, foto_path: null,
})

test.describe('sincronização entre dois aparelhos', () => {
  let srv: ServidorMemoria
  let celular: Aparelho
  let pc: Aparelho

  test.beforeEach(async ({ browser }, info) => {
    const baseURL = String(info.project.use.baseURL)
    srv = new ServidorMemoria()
    celular = await abrirAparelho(browser, baseURL, srv)
    pc = await abrirAparelho(browser, baseURL, srv)
  })
  test.afterEach(async () => {
    await celular.ctx.close()
    await pc.ctx.close()
  })

  test('nota criada sem internet aparece no PC quando a conexão volta', async () => {
    await definirOffline(celular, true)
    const l = await salvarNaPagina(celular.page, 'books', livro)
    const n = await salvarNaPagina(celular.page, 'notes', nota(l.id, 'escrita no modo avião'))

    // offline: fica no aparelho
    await expect(celular.page.getByText('Salvo no aparelho').filter({ visible: true }).first()).toBeVisible()
    await celular.page.waitForTimeout(2500) // passa o debounce: nada pode chegar ao servidor
    expect(srv.tabela('notes').has(n.id)).toBe(false)

    // volta a internet: o evento "online" dispara a sincronização
    await definirOffline(celular, false)
    await expect.poll(() => srv.tabela('notes').get(n.id)?.comentario, { timeout: 15_000 }).toBe('escrita no modo avião')
    await expect(celular.page.getByText('Sincronizado').filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 })

    // o PC volta ao app (visibilitychange) e recebe a nota
    await pc.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect.poll(async () => (await lerNota(pc.page, n.id))?.comentario, { timeout: 15_000 }).toBe('escrita no modo avião')
    await pc.page.goto(`/nota/${n.id}`)
    await expect(pc.page.getByText('escrita no modo avião')).toBeVisible()
  })

  test('edição nos dois aparelhos não apaga texto', async () => {
    const l = await salvarNaPagina(celular.page, 'books', livro)
    const n = await salvarNaPagina(celular.page, 'notes', nota(l.id, 'original'))
    await sincronizar(celular.page)
    await expect.poll(() => srv.tabela('notes').has(n.id)).toBe(true)
    await sincronizar(pc.page)
    await expect.poll(async () => (await lerNota(pc.page, n.id))?.comentario).toBe('original')

    // os dois editam sem internet; o PC edita por último (vence)
    await definirOffline(celular, true)
    await definirOffline(pc, true)
    const notaCel = await lerNota(celular.page, n.id)
    await salvarNaPagina(celular.page, 'notes', { ...notaCel, comentario: 'versão do celular' })
    await celular.page.waitForTimeout(50)
    const notaPc = await lerNota(pc.page, n.id)
    await salvarNaPagina(pc.page, 'notes', { ...notaPc, comentario: 'versão do PC' })

    // o celular reconecta primeiro, depois o PC
    await definirOffline(celular, false)
    await expect.poll(() => srv.tabela('notes').get(n.id)?.comentario, { timeout: 15_000 }).toBe('versão do celular')
    await definirOffline(pc, false)
    await expect.poll(() => srv.tabela('notes').get(n.id)?.comentario, { timeout: 15_000 }).toBe('versão do PC')
    await sincronizar(pc.page)
    await sincronizar(celular.page)

    // nenhum texto sumiu: a vencedora está na nota e a perdedora em note_conflicts, nos dois aparelhos
    const conflitos = [...srv.tabela('note_conflicts').values()].filter((c) => c.note_id === n.id && !c.deleted_at)
    expect(conflitos.map((c) => c.comentario)).toEqual(['versão do celular'])
    for (const { page } of [celular, pc]) {
      await expect.poll(async () => (await lerNota(page, n.id))?.comentario, { timeout: 15_000 }).toBe('versão do PC')
      await page.goto(`/nota/${n.id}`)
      await expect(page.getByText('versão do PC')).toBeVisible()
      await expect(page.getByText(/Esta nota foi editada em outro aparelho/)).toBeVisible()
      await page.getByRole('button', { name: 'Comparar' }).click()
      await expect(page.getByText('versão do celular')).toBeVisible()
    }
  })
  test('mesmo livro cadastrado nos dois aparelhos sem internet vira um só', async () => {
    const isbn = '9788535914849'
    await definirOffline(celular, true)
    await definirOffline(pc, true)
    const livroPc = await salvarNaPagina(pc.page, 'books', { ...livro, isbn_13: isbn, titulo: 'Cópia do PC' })
    const livroCel = await salvarNaPagina(celular.page, 'books', { ...livro, isbn_13: isbn, titulo: 'Cópia do celular' })
    const n = await salvarNaPagina(celular.page, 'notes', nota(livroCel.id, 'nota feita no celular'))

    await definirOffline(pc, false)
    await expect.poll(() => srv.tabela('books').has(livroPc.id), { timeout: 15_000 }).toBe(true)
    await definirOffline(celular, false)
    await expect.poll(() => srv.tabela('notes').get(n.id)?.book_id, { timeout: 15_000 }).toBe(livroPc.id)
    await sincronizar(celular.page)
    await expect.poll(() => srv.tabela('books').get(livroCel.id)?.deleted_at ?? null, { timeout: 15_000 }).not.toBeNull()

    // o PC vê a nota do celular no livro dele, e a biblioteca do celular mostra um livro só
    await sincronizar(pc.page)
    await pc.page.goto(`/livro/${livroPc.id}`)
    await expect(pc.page.getByText('nota feita no celular')).toBeVisible({ timeout: 15_000 })
    await celular.page.goto('/')
    await expect(celular.page.getByRole('link', { name: /Cópia do PC/ })).toBeVisible()
    await expect(celular.page.getByRole('link', { name: /Cópia do celular/ })).toHaveCount(0)
  })
})
