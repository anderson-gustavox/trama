import type { NomeTabela } from '../dados/tipos'
import { ErroRemoto, type ClienteRemoto, type CursorPull, type RegistroRemoto, type ResultadoUpsert } from './remoto'

/**
 * Servidor em memória que imita o Supabase para os testes:
 * RPC sync_upsert (last-write-wins), sincronizado_em com relógio do servidor
 * (microssegundos e "+00:00", como o Postgres), FK de notes → books e Storage.
 */
export class ServidorFalso implements ClienteRemoto {
  tabelas = new Map<NomeTabela, Map<string, RegistroRemoto>>()
  fotos = new Map<string, Blob>()
  chamadas: { metodo: string; tabela?: string; desde?: CursorPull | null }[] = []
  /** Erros a lançar nas próximas chamadas (um por chamada). */
  falhas: ErroRemoto[] = []
  offline = false
  /** Executado no meio do upsert (simula edição durante o envio). */
  duranteUpsert: ((tabela: NomeTabela) => Promise<void>) | null = null
  private tique = 0

  constructor(readonly userId: string) {}

  private tabela(t: NomeTabela) {
    let m = this.tabelas.get(t)
    if (!m) { m = new Map(); this.tabelas.set(t, m) }
    return m
  }

  /** Relógio do servidor: 2026-12-24T10:00:00.000001+00:00, ...000002, ... */
  agora(): string {
    this.tique++
    const seg = Math.floor(this.tique / 1_000_000)
    const micro = String(this.tique % 1_000_000).padStart(6, '0')
    const base = new Date(Date.UTC(2026, 11, 24, 10, 0, seg)).toISOString().slice(0, 19)
    return `${base}.${micro}+00:00`
  }

  private verificar(metodo: string, tabela?: string, desde?: CursorPull | null) {
    this.chamadas.push({ metodo, tabela, desde })
    if (this.offline) throw new ErroRemoto('TypeError: Failed to fetch', { rede: true, status: 0 })
    const f = this.falhas.shift()
    if (f) throw f
  }

  /** Grava direto no servidor (simula outro aparelho). */
  gravarDireto(tabela: NomeTabela, r: Record<string, unknown>): RegistroRemoto {
    const reg = { user_id: this.userId, created_at: new Date().toISOString(), deleted_at: null, ...r, sincronizado_em: this.agora() } as unknown as RegistroRemoto
    this.tabela(tabela).set(reg.id, reg)
    return reg
  }

  ler(tabela: NomeTabela, id: string) { return this.tabela(tabela).get(id) }

  /** Como o Postgres devolve: "+00:00" e microssegundos. */
  private saida(r: RegistroRemoto): RegistroRemoto {
    const s: Record<string, unknown> = { ...r }
    for (const c of ['created_at', 'updated_at', 'deleted_at', 'detectado_em']) {
      const v = s[c]
      if (typeof v === 'string') s[c] = new Date(v).toISOString().replace('Z', '000+00:00')
    }
    return s as RegistroRemoto
  }

  async upsert(tabela: NomeTabela, registros: RegistroRemoto[]): Promise<ResultadoUpsert[]> {
    this.verificar('upsert', tabela)
    if (this.duranteUpsert) await this.duranteUpsert(tabela)
    const t = this.tabela(tabela)
    const porId = new Map<string, RegistroRemoto>()
    for (const r of registros) {
      const ant = porId.get(r.id)
      if (!ant || Date.parse(r.updated_at) > Date.parse(ant.updated_at)) porId.set(r.id, r)
    }
    // valida tudo antes de gravar (transação)
    for (const r of porId.values()) {
      const existente = t.get(r.id)
      if ((r.user_id ?? this.userId) !== this.userId || (existente && existente.user_id !== this.userId)) {
        throw new ErroRemoto('new row violates row-level security policy', { codigo: '42501', status: 403 })
      }
      if (tabela === 'books' && r.isbn_13 && !r.deleted_at) {
        const outro = [...t.values()].find((x) => x.id !== r.id && x.isbn_13 === r.isbn_13 && !x.deleted_at)
        if (outro) throw new ErroRemoto('duplicate key value violates unique constraint "books_user_isbn13_unico"', { codigo: '23505', status: 409 })
      }
      if (tabela === 'notes' && !this.tabela('books').has(String(r.book_id))) {
        throw new ErroRemoto('violates foreign key constraint', { codigo: '23503', status: 409 })
      }
    }
    const saida: ResultadoUpsert[] = []
    for (const r of porId.values()) {
      const existente = t.get(r.id)
      if (!existente) {
        t.set(r.id, { ...r, user_id: this.userId, sincronizado_em: this.agora() })
        saida.push({ id: r.id, aceito: true, versao_servidor: null })
      } else if (Date.parse(r.updated_at) > Date.parse(existente.updated_at)) {
        t.set(r.id, { ...r, user_id: existente.user_id, created_at: existente.created_at, sincronizado_em: this.agora() })
        saida.push({ id: r.id, aceito: true, versao_servidor: null })
      } else if (Date.parse(r.updated_at) === Date.parse(existente.updated_at)) {
        saida.push({ id: r.id, aceito: true, versao_servidor: null })
      } else {
        saida.push({ id: r.id, aceito: false, versao_servidor: this.saida(existente) })
      }
    }
    return saida
  }

  async puxar(tabela: NomeTabela, desde: CursorPull | null, limite: number): Promise<RegistroRemoto[]> {
    this.verificar('puxar', tabela, desde)
    const micros = (s: string) => {
      const m = /\.(\d+)/.exec(s)
      const frac = (m?.[1] ?? '').padEnd(6, '0').slice(0, 6)
      return Math.floor(Date.parse(s) / 1000) * 1_000_000 + Number(frac)
    }
    return [...this.tabela(tabela).values()]
      .filter((r) => !desde || micros(String(r.sincronizado_em)) >= micros(desde.em))
      .sort((a, b) => micros(String(a.sincronizado_em)) - micros(String(b.sincronizado_em)) || a.id.localeCompare(b.id))
      .slice(0, limite)
      .map((r) => this.saida(r))
  }

  async buscarNotas(ids: string[]): Promise<RegistroRemoto[]> {
    this.verificar('buscarNotas', 'notes')
    return ids.map((id) => this.tabela('notes').get(id)).filter((r): r is RegistroRemoto => !!r).map((r) => this.saida(r))
  }

  async buscarLivroPorIsbn13(isbn13: string): Promise<RegistroRemoto | null> {
    this.verificar('buscarLivroPorIsbn13', 'books')
    const r = [...this.tabela('books').values()].find((x) => x.isbn_13 === isbn13 && !x.deleted_at)
    return r ? this.saida(r) : null
  }

  async enviarFoto(path: string, blob: Blob): Promise<void> {
    this.verificar('enviarFoto')
    if (!path.startsWith(`${this.userId}/`)) throw new ErroRemoto('RLS', { codigo: '42501', status: 403 })
    this.fotos.set(path, blob)
  }
}
