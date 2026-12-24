import type { NomeTabela } from '../dados/tipos'

/** Registro como vem/vai para o servidor (JSON). */
export type RegistroRemoto = Record<string, unknown> & { id: string; updated_at: string }

/** Uma linha do retorno da RPC `sync_upsert`. */
export interface ResultadoUpsert {
  id: string
  aceito: boolean
  /** Presente quando `aceito = false`: a versão vencedora do servidor. */
  versao_servidor: RegistroRemoto | null
}

/** Ponto do cursor do pull: última linha recebida. */
export interface CursorPull {
  em: string // sincronizado_em, exatamente como veio do servidor
  id: string
}

/**
 * O que a sincronização precisa do servidor. A implementação real usa o Supabase
 * (`supabaseRemoto.ts`); os testes usam um servidor em memória.
 */
export interface ClienteRemoto {
  /** RPC `sync_upsert`: last-write-wins por updated_at. */
  upsert(tabela: NomeTabela, registros: RegistroRemoto[]): Promise<ResultadoUpsert[]>
  /** Linhas com `sincronizado_em >= desde.em`, ordenadas por (sincronizado_em, id). */
  puxar(tabela: NomeTabela, desde: CursorPull | null, limite: number): Promise<RegistroRemoto[]>
  /** Versão atual de notas no servidor (para detectar conflitos antes do envio). */
  buscarNotas(ids: string[]): Promise<RegistroRemoto[]>
  /** Livro vivo do usuário com esse ISBN-13 (para unir duplicados após erro 23505). */
  buscarLivroPorIsbn13(isbn13: string): Promise<RegistroRemoto | null>
  /** Envia (ou substitui) um arquivo no bucket 'fotos-notas'. */
  enviarFoto(path: string, blob: Blob): Promise<void>
}

export type TipoErro = 'rede' | 'sessao' | 'servidor' | 'item' | 'definitivo'

/** Erro normalizado vindo do servidor. */
export class ErroRemoto extends Error {
  readonly codigo: string | null
  readonly status: number | null
  readonly tipo: TipoErro

  constructor(mensagem: string, opcoes: { codigo?: string | null; status?: number | null; rede?: boolean } = {}) {
    super(mensagem)
    this.name = 'ErroRemoto'
    this.codigo = opcoes.codigo ?? null
    this.status = opcoes.status ?? null
    this.tipo = classificar(this.codigo, this.status, opcoes.rede ?? false)
  }
}

/** Códigos do Postgres que não se resolvem repetindo o mesmo dado. */
const DEFINITIVOS = new Set([
  '42501', // sem permissão (RLS)
  '23505', // duplicado (ex.: ISBN já na biblioteca)
  '23502', // not null
  '23514', // check
  '22023', // parâmetro inválido
  '22P02', // texto inválido para o tipo
  '22007', '22008', // data inválida
])

function classificar(codigo: string | null, status: number | null, rede: boolean): TipoErro {
  if (rede || status === 0) return 'rede'
  if (status === 401 || codigo === 'PGRST301' || codigo === 'PGRST303') return 'sessao'
  if (codigo === '23503') return 'item' // pai ainda não chegou: tenta de novo depois
  if (codigo && DEFINITIVOS.has(codigo)) return 'definitivo'
  if (status === 429 || (status !== null && status >= 500)) return 'servidor'
  if (codigo && /^(22|23|42)/.test(codigo)) return 'definitivo'
  return 'servidor'
}

/** Converte qualquer erro lançado em ErroRemoto. */
export function comoErroRemoto(e: unknown): ErroRemoto {
  if (e instanceof ErroRemoto) return e
  if (e instanceof TypeError) return new ErroRemoto(e.message, { rede: true })
  return new ErroRemoto(e instanceof Error ? e.message : String(e))
}
