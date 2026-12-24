import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BancoTrama, definirResolvedorUrlRemota, excluir, salvar, salvarFotoLocal, urlDaFoto } from '../dados/db'
import type { Livro, Nota } from '../dados/tipos'
import { derivarEstado, type InfoSync } from './estado'
import { limparDadosLocais } from './index'
import { executarCiclo, MAX_TENTATIVAS_ITEM } from './motor'
import { ErroRemoto } from './remoto'
import { ServidorFalso } from './servidorFalso'
import { BACKOFF_MAX_MS, calcularBackoff, criarSincronizador } from './sincronizador'

const U = '11111111-1111-1111-1111-111111111111'

let bancos: BancoTrama[] = []
function novoBanco() {
  const b = new BancoTrama(`teste-${crypto.randomUUID()}`)
  bancos.push(b)
  return b
}
afterEach(async () => {
  await Promise.all(bancos.map((b) => b.delete()))
  bancos = []
})

const livroBase: Omit<Livro, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'deleted_at'> = {
  isbn_10: null, isbn_13: null, titulo: 'Livro', autores: ['Fulana'], editora: null, total_paginas: 100,
  capa_url: null, cor_principal: null, status: 'lendo', iniciado_em: null, terminado_em: null,
}
const notaBase = (book_id: string, comentario: string) => ({
  book_id, chapter_id: null, pagina: 1, trecho: 'trecho', comentario, foto_path: null,
})

let banco: BancoTrama
let srv: ServidorFalso
const ciclo = (b = banco, s = srv) => executarCiclo({ banco: b, remoto: s, userId: U })

beforeEach(() => {
  banco = novoBanco()
  srv = new ServidorFalso(U)
})

describe('fila e push', () => {
  it('envia o que está na fila e esvazia a fila', async () => {
    const l = await salvar(banco, 'books', U, livroBase)
    const r = await ciclo()
    expect(r.ok).toBe(true)
    expect(srv.ler('books', l.id)?.titulo).toBe('Livro')
    expect(await banco.fila_sync.count()).toBe(0)
    expect(await banco.bases.get(['books', l.id])).toMatchObject({ updated_at: l.updated_at })
  })

  it('respeita a ordem fixa: livro antes da nota (FK)', async () => {
    const l = await salvar(banco, 'books', U, livroBase)
    await salvar(banco, 'notes', U, notaBase(l.id, 'oi'))
    const r = await ciclo()
    expect(r.ok).toBe(true)
    const ordem = srv.chamadas.filter((c) => c.metodo === 'upsert').map((c) => c.tabela)
    expect(ordem).toEqual(['books', 'notes'])
  })

  it('edição feita durante o envio continua na fila', async () => {
    const l = await salvar(banco, 'books', U, livroBase)
    srv.duranteUpsert = async () => {
      srv.duranteUpsert = null
      await new Promise((ok) => setTimeout(ok, 2)) // garante updated_at diferente
      await salvar(banco, 'books', U, { ...l, titulo: 'Editado no meio' })
    }
    await ciclo()
    expect(await banco.fila_sync.count()).toBe(1)
    await ciclo()
    expect(await banco.fila_sync.count()).toBe(0)
    expect(srv.ler('books', l.id)?.titulo).toBe('Editado no meio')
  })

  it('não manda sincronizado_em ao servidor', async () => {
    const l = await salvar(banco, 'books', U, livroBase)
    await ciclo()
    await ciclo() // o pull grava sincronizado_em localmente
    expect((await banco.books.get(l.id))?.sincronizado_em).toBeTruthy()
    const espiao = vi.spyOn(srv, 'upsert')
    await salvar(banco, 'books', U, { ...(await banco.books.get(l.id))!, titulo: 'X' })
    await ciclo()
    expect(espiao.mock.calls[0]![1][0]).not.toHaveProperty('sincronizado_em')
  })
})

describe('conflitos (last-write-wins)', () => {
  async function prepararNotaSincronizada() {
    const l = await salvar(banco, 'books', U, livroBase)
    const n = await salvar(banco, 'notes', U, notaBase(l.id, 'original'))
    await ciclo()
    return n
  }

  it('versão local mais antiga é rejeitada, vira note_conflicts e a do servidor é aplicada', async () => {
    const n = await prepararNotaSincronizada()
    // edição local (offline) ...
    const local = await salvar(banco, 'notes', U, { ...n, comentario: 'texto do celular' })
    // ... e outro aparelho grava depois, com updated_at mais novo
    srv.gravarDireto('notes', { ...srv.ler('notes', n.id)!, comentario: 'texto do PC', updated_at: new Date(Date.parse(local.updated_at) + 60_000).toISOString() })

    const r = await ciclo()
    expect(r.ok).toBe(true)
    expect(r.conflitos).toBe(1)
    expect((await banco.notes.get(n.id))?.comentario).toBe('texto do PC')
    const conflitos = await banco.note_conflicts.where('note_id').equals(n.id).toArray()
    expect(conflitos).toHaveLength(1)
    expect(conflitos[0]!.comentario).toBe('texto do celular')
    // o conflito também sobe para a nuvem, no mesmo ciclo
    expect(srv.ler('note_conflicts', conflitos[0]!.id)?.comentario).toBe('texto do celular')
    expect(await banco.fila_sync.count()).toBe(0)
  })

  it('versão local mais nova vence, e a do servidor (nunca vista) vira note_conflicts', async () => {
    const n = await prepararNotaSincronizada()
    srv.gravarDireto('notes', { ...srv.ler('notes', n.id)!, comentario: 'texto do PC', updated_at: new Date(Date.parse(n.updated_at) + 1000).toISOString() })
    await new Promise((ok) => setTimeout(ok, 5))
    const local = await salvar(banco, 'notes', U, { ...n, comentario: 'texto do celular' })
    // garante que a local é a mais nova
    await banco.notes.update(n.id, { updated_at: new Date(Date.parse(local.updated_at) + 120_000).toISOString() })

    const r = await ciclo()
    expect(r.conflitos).toBe(1)
    expect(srv.ler('notes', n.id)?.comentario).toBe('texto do celular')
    const conflitos = await banco.note_conflicts.toArray()
    expect(conflitos.map((c) => c.comentario)).toEqual(['texto do PC'])
  })

  it('mesmo texto dos dois lados não gera conflito', async () => {
    const n = await prepararNotaSincronizada()
    const local = await salvar(banco, 'notes', U, { ...n, comentario: 'igual' })
    srv.gravarDireto('notes', { ...srv.ler('notes', n.id)!, comentario: 'igual', updated_at: new Date(Date.parse(local.updated_at) + 1000).toISOString() })
    const r = await ciclo()
    expect(r.conflitos).toBe(0)
    expect(await banco.note_conflicts.count()).toBe(0)
  })

  it('livro com versão antiga: servidor vence sem criar conflito', async () => {
    const l = await salvar(banco, 'books', U, livroBase)
    await ciclo()
    const local = await salvar(banco, 'books', U, { ...l, titulo: 'Velho' })
    srv.gravarDireto('books', { ...srv.ler('books', l.id)!, titulo: 'Novo', updated_at: new Date(Date.parse(local.updated_at) + 1000).toISOString() })
    await ciclo()
    expect((await banco.books.get(l.id))?.titulo).toBe('Novo')
    expect(await banco.note_conflicts.count()).toBe(0)
  })
})

describe('pull incremental', () => {
  it('baixa registros de outro aparelho e avança o cursor por sincronizado_em', async () => {
    const livro = srv.gravarDireto('books', { ...livroBase, id: crypto.randomUUID(), titulo: 'Do PC', updated_at: '2026-12-01T00:00:00.000Z' })
    await ciclo()
    expect((await banco.books.get(livro.id))?.titulo).toBe('Do PC')
    // datas normalizadas para o formato do JS
    expect((await banco.books.get(livro.id))?.updated_at).toBe('2026-12-01T00:00:00.000Z')
    const cursor = (await banco.meta.get('cursor:books'))?.valor as { em: string }
    expect(cursor.em).toBe(livro.sincronizado_em)

    // alteração feita offline há dias (updated_at ANTIGO) chega agora: precisa ser baixada
    const atrasado = srv.gravarDireto('books', { ...livroBase, id: crypto.randomUUID(), titulo: 'Offline', updated_at: '2020-01-01T00:00:00.000Z' })
    srv.chamadas = []
    await ciclo()
    expect((await banco.books.get(atrasado.id))?.titulo).toBe('Offline')
    const pullBooks = srv.chamadas.find((c) => c.metodo === 'puxar' && c.tabela === 'books')
    expect(pullBooks?.desde).not.toBeNull() // incremental, não do zero
  })

  it('pagina sem perder registros', async () => {
    const ids = Array.from({ length: 7 }, () => srv.gravarDireto('books', { ...livroBase, id: crypto.randomUUID(), updated_at: '2026-12-01T00:00:00.000Z' }).id)
    await executarCiclo({ banco, remoto: srv, userId: U, limitePull: 3 })
    expect(await banco.books.count()).toBe(7)
    for (const id of ids) expect(await banco.books.get(id)).toBeTruthy()
  })

  it('não coloca na fila o que veio do servidor e ignora versão mais velha', async () => {
    const l = await salvar(banco, 'books', U, { ...livroBase, titulo: 'Local novo' })
    await ciclo()
    srv.tabelas.get('books')!.set(l.id, { ...srv.ler('books', l.id)!, titulo: 'Velho', updated_at: '2000-01-01T00:00:00.000Z', sincronizado_em: srv.agora() })
    await ciclo()
    expect((await banco.books.get(l.id))?.titulo).toBe('Local novo')
    expect(await banco.fila_sync.count()).toBe(0)
  })

  it('dois aparelhos: nota criada sem internet aparece no outro quando a conexão volta', async () => {
    const celular = banco
    const pc = novoBanco()
    const l = await salvar(celular, 'books', U, livroBase)
    const n = await salvar(celular, 'notes', U, notaBase(l.id, 'escrita no avião'))
    srv.offline = true
    const r1 = await ciclo(celular)
    expect(r1.ok).toBe(false)
    expect(r1.erro?.tipo).toBe('rede')
    srv.offline = false
    expect((await ciclo(celular)).ok).toBe(true)
    await ciclo(pc)
    expect((await pc.notes.get(n.id))?.comentario).toBe('escrita no avião')
  })
})

describe('exclusão lógica', () => {
  it('a exclusão sobe e chega ao outro aparelho', async () => {
    const pc = novoBanco()
    const l = await salvar(banco, 'books', U, livroBase)
    await ciclo()
    await ciclo(pc)
    await new Promise((ok) => setTimeout(ok, 2))
    await excluir(banco, 'books', l.id)
    await ciclo()
    expect(srv.ler('books', l.id)?.deleted_at).toBeTruthy()
    await ciclo(pc)
    expect((await pc.books.get(l.id))?.deleted_at).toBeTruthy()
  })
})

describe('erros e retry', () => {
  it('erro de rede não conta tentativa', async () => {
    await salvar(banco, 'books', U, livroBase)
    srv.offline = true
    await ciclo()
    expect((await banco.fila_sync.toArray())[0]!.tentativas).toBe(0)
  })

  it('FK ausente (23503) mantém o item e soma tentativa; depois de N vira definitivo', async () => {
    const n = await salvar(banco, 'notes', U, notaBase(crypto.randomUUID(), 'órfã'))
    const r = await ciclo()
    expect(r.ok).toBe(true) // ciclo segue, o item fica
    const item = (await banco.fila_sync.toArray())[0]!
    expect(item.registro_id).toBe(n.id)
    expect(item.tentativas).toBe(1)
    expect(item.ultimo_erro).toMatch(/^item: 23503/)
    await banco.fila_sync.update(item.seq!, { tentativas: MAX_TENTATIVAS_ITEM - 1 })
    const r2 = await ciclo()
    expect(r2.itensComErro).toBe(1)
    expect((await banco.fila_sync.toArray())[0]!.ultimo_erro).toMatch(/^definitivo/)
  })

  it('erro definitivo (42501) isola o registro e não trava os outros', async () => {
    const bom = await salvar(banco, 'books', U, livroBase)
    const ruim = await salvar(banco, 'books', U, { ...livroBase, titulo: 'ruim' })
    srv.gravarDireto('books', { ...livroBase, id: ruim.id, user_id: 'outra-pessoa', updated_at: '2000-01-01T00:00:00.000Z' })
    const r = await ciclo()
    expect(srv.ler('books', bom.id)).toBeTruthy()
    expect(r.itensComErro).toBe(1)
    const fila = await banco.fila_sync.toArray()
    expect(fila.map((i) => i.registro_id)).toEqual([ruim.id])
    expect(fila[0]!.ultimo_erro).toMatch(/^definitivo: 42501/)
    // não é reenviado no próximo ciclo...
    srv.chamadas = []
    await ciclo()
    expect(srv.chamadas.filter((c) => c.metodo === 'upsert')).toHaveLength(0)
    // ...até o usuário editar o registro
    await salvar(banco, 'books', U, { ...ruim, titulo: 'corrigido' })
    expect((await banco.fila_sync.toArray())[0]!.ultimo_erro).toBeNull()
  })

  it('backoff exponencial com teto de 5 min e variação de ±20%', () => {
    expect(calcularBackoff(0, 0.5)).toBe(1000)
    expect(calcularBackoff(3, 0.5)).toBe(8000)
    expect(calcularBackoff(30, 0.5)).toBe(BACKOFF_MAX_MS)
    expect(calcularBackoff(3, 0)).toBe(6400)
    expect(calcularBackoff(3, 0.9999)).toBeLessThanOrEqual(9600)
  })

  it('o sincronizador agenda nova tentativa após falha e zera ao conseguir', async () => {
    const agendados: { fn: () => void; ms: number }[] = []
    const s = criarSincronizador({
      banco, remoto: srv, userId: U,
      agendar: (fn, ms) => { agendados.push({ fn, ms }); return agendados.length },
      cancelar: () => {},
      aleatorio: () => 0.5,
      travar: (fn) => fn(),
    })
    await salvar(banco, 'books', U, livroBase)
    srv.falhas.push(new ErroRemoto('indisponível', { status: 503 }))
    await s.sincronizarAgora()
    expect(s.falhasSeguidas).toBe(1)
    expect(agendados.at(-1)!.ms).toBe(2000)
    srv.falhas.push(new ErroRemoto('indisponível', { status: 503 }))
    await s.sincronizarAgora()
    expect(agendados.at(-1)!.ms).toBe(4000)
    await s.sincronizarAgora()
    expect(s.falhasSeguidas).toBe(0)
    expect(await banco.fila_sync.count()).toBe(0)
    s.parar()
  })

  it('avisarAlteracao usa debounce de 2 s', () => {
    const agendados: number[] = []
    const s = criarSincronizador({ banco, remoto: srv, userId: U, agendar: (_fn, ms) => { agendados.push(ms); return 1 }, cancelar: () => {} })
    s.avisarAlteracao()
    expect(agendados).toEqual([2000])
    s.parar()
  })
})

describe('fotos', () => {
  it('foto pendente é enviada ao bucket e marcada como enviada', async () => {
    const path = `${U}/nota-1.webp`
    await salvarFotoLocal(banco, path, new Blob(['abc'], { type: 'image/webp' }))
    await ciclo()
    expect(srv.fotos.has(path)).toBe(true)
    expect((await banco.fotos.get(path))?.enviada).toBe(1)
  })

  it('urlDaFoto usa o blob local ou, sem ele, a URL assinada', async () => {
    const path = `${U}/nota-2.webp`
    await salvarFotoLocal(banco, path, new Blob(['abc'], { type: 'image/webp' }))
    expect(await urlDaFoto(banco, path)).toMatch(/^blob:/)
    definirResolvedorUrlRemota(async (p) => `https://exemplo.supabase.co/assinada/${p}`)
    expect(await urlDaFoto(banco, `${U}/so-na-nuvem.webp`)).toBe(`https://exemplo.supabase.co/assinada/${U}/so-na-nuvem.webp`)
  })
})

describe('estado e limpeza', () => {
  const info = (p: Partial<InfoSync> = {}): InfoSync => ({ rodando: false, erro: null, itensComErro: 0, ultimoSync: '2026-12-24T10:00:00.000Z', semConexao: false, ...p })

  it('deriva os 4 estados', () => {
    expect(derivarEstado(info({ rodando: true }), 3, true)).toBe('sincronizando')
    expect(derivarEstado(info({ erro: 'x' }), 0, true)).toBe('erro')
    expect(derivarEstado(info({ itensComErro: 1 }), 1, true)).toBe('erro')
    expect(derivarEstado(info(), 2, true)).toBe('local')
    expect(derivarEstado(info(), 0, false)).toBe('local')
    expect(derivarEstado(info(), 0, true)).toBe('sincronizado')
  })

  it('limparDadosLocais apaga tudo do usuário anterior', async () => {
    const l = await salvar(banco, 'books', U, livroBase)
    await salvar(banco, 'notes', U, notaBase(l.id, 'x') as Omit<Nota, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'deleted_at'>)
    await salvarFotoLocal(banco, `${U}/f.webp`, new Blob(['a']))
    await banco.meta.put({ chave: 'cursor:books', valor: { em: 'x', id: 'y' } })
    await limparDadosLocais(banco)
    for (const t of banco.tables) expect(await t.count()).toBe(0)
  })
})

describe('sair durante a sincronização', () => {
  it('limparDadosLocais espera o ciclo em andamento antes de apagar', async () => {
    const { iniciarSync, limparDadosLocais: limpar } = await import('./index')
    srv.gravarDireto('books', { ...livroBase, id: crypto.randomUUID(), updated_at: '2026-12-01T00:00:00.000Z' })
    let liberar!: () => void
    const portao = new Promise<void>((ok) => { liberar = ok })
    const puxarOriginal = srv.puxar.bind(srv)
    srv.puxar = async (...args) => { await portao; return puxarOriginal(...args) }
    ;(globalThis as any).window ??= { addEventListener() {}, removeEventListener() {} }
    ;(globalThis as any).document ??= { addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' }
    const parar = iniciarSync(U, { banco, remoto: srv })
    await new Promise((ok) => setTimeout(ok, 20)) // ciclo começou e está preso no pull
    const limpando = limpar(banco)
    liberar()
    await limpando
    expect(await banco.books.count()).toBe(0)
    parar()
  })
})

describe('livro duplicado em dois aparelhos (23505)', () => {
  it('une as cópias: filhos passam para o livro do servidor e a cópia local é excluída', async () => {
    const celular = banco
    const pc = novoBanco()
    const isbn = '9788535914849'
    // os dois cadastram o mesmo livro sem internet, cada um com suas coisas
    const livroPc = await salvar(pc, 'books', U, { ...livroBase, isbn_13: isbn, titulo: 'Do PC' })
    await salvar(pc, 'notes', U, notaBase(livroPc.id, 'nota do PC'))
    const livroCel = await salvar(celular, 'books', U, { ...livroBase, isbn_13: isbn, titulo: 'Do celular' })
    const cap = await salvar(celular, 'chapters', U, { book_id: livroCel.id, numero: 1, titulo: null, ordem: 1 })
    const notaCel = await salvar(celular, 'notes', U, { ...notaBase(livroCel.id, 'nota do celular'), chapter_id: cap.id })
    const reg = await salvar(celular, 'reading_logs', U, { book_id: livroCel.id, data: '2026-12-24', pagina_inicial: 0, pagina_final: 20 })
    const outraNota = await salvar(celular, 'notes', U, notaBase(livroCel.id, 'liga ao livro'))
    const lig = await salvar(celular, 'note_links', U, { origem_note_id: outraNota.id, destino_book_id: livroCel.id, destino_chapter_id: null, destino_note_id: null })

    expect((await ciclo(pc)).ok).toBe(true)
    const r = await ciclo(celular)
    expect(r.ok).toBe(true)
    expect(r.itensComErro).toBe(0)

    // tudo do celular agora aponta para o livro do servidor (o do PC)
    for (const [t, id, campo] of [
      ['chapters', cap.id, 'book_id'], ['notes', notaCel.id, 'book_id'], ['reading_logs', reg.id, 'book_id'], ['note_links', lig.id, 'destino_book_id'],
    ] as const) {
      expect((await celular.table(t).get(id))[campo]).toBe(livroPc.id)
      expect(srv.ler(t, id)?.[campo]).toBe(livroPc.id)
    }
    expect((await celular.books.get(livroCel.id))?.deleted_at).toBeTruthy()
    expect((await celular.books.get(livroPc.id))?.titulo).toBe('Do PC')

    // próximo ciclo sobe a exclusão da cópia (sem conflito no índice único) e esvazia a fila
    const r2 = await ciclo(celular)
    expect(r2.ok).toBe(true)
    expect(await celular.fila_sync.count()).toBe(0)
    expect(srv.ler('books', livroCel.id)?.deleted_at).toBeTruthy()

    // idempotente: rodar de novo não muda nada
    await ciclo(celular)
    expect(await celular.fila_sync.count()).toBe(0)

    // o PC recebe as notas do celular no livro dele
    await ciclo(pc)
    const notasPc = await pc.notes.where('book_id').equals(livroPc.id).toArray()
    expect(notasPc.map((n) => n.comentario).sort()).toEqual(['liga ao livro', 'nota do PC', 'nota do celular'])
  })

  it('sem livro correspondente no servidor, o 23505 vira erro definitivo', async () => {
    const l = await salvar(banco, 'books', U, { ...livroBase, isbn_13: '9780000000002' })
    srv.falhas.push(new ErroRemoto('dup', { codigo: '23505', status: 409 }), new ErroRemoto('dup', { codigo: '23505', status: 409 }))
    const r = await ciclo()
    expect(r.itensComErro).toBe(1)
    expect((await banco.fila_sync.toArray())[0]!.registro_id).toBe(l.id)
  })
})
