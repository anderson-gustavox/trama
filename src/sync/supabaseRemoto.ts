import type { SupabaseClient } from '@supabase/supabase-js'
import type { NomeTabela } from '../dados/tipos'
import { ErroRemoto, type ClienteRemoto, type CursorPull, type RegistroRemoto, type ResultadoUpsert } from './remoto'

interface ErroPostgrest { message: string; code?: string }

function erroDe(error: ErroPostgrest, status: number | undefined): ErroRemoto {
  const rede = status === 0 || /fetch|network|Failed to fetch|Load failed/i.test(error.message)
  return new ErroRemoto(error.message, { codigo: error.code || null, status: status ?? null, rede })
}

const BLOCO_IDS = 100

/** Cliente remoto real: Supabase (RPC sync_upsert, PostgREST e Storage). */
export function criarRemotoSupabase(supabase: SupabaseClient): ClienteRemoto {
  return {
    async upsert(tabela: NomeTabela, registros: RegistroRemoto[]): Promise<ResultadoUpsert[]> {
      const { data, error, status } = await supabase.rpc('sync_upsert', { tabela, registros })
      if (error) throw erroDe(error, status)
      return (data ?? []) as ResultadoUpsert[]
    },

    async puxar(tabela: NomeTabela, desde: CursorPull | null, limite: number): Promise<RegistroRemoto[]> {
      let consulta = supabase.from(tabela).select('*')
      if (desde) consulta = consulta.gte('sincronizado_em', desde.em)
      const { data, error, status } = await consulta
        .order('sincronizado_em', { ascending: true })
        .order('id', { ascending: true })
        .limit(limite)
      if (error) throw erroDe(error, status)
      return (data ?? []) as RegistroRemoto[]
    },

    async buscarNotas(ids: string[]): Promise<RegistroRemoto[]> {
      const saida: RegistroRemoto[] = []
      for (let i = 0; i < ids.length; i += BLOCO_IDS) {
        const { data, error, status } = await supabase
          .from('notes')
          .select('id, updated_at, trecho, comentario, deleted_at')
          .in('id', ids.slice(i, i + BLOCO_IDS))
        if (error) throw erroDe(error, status)
        saida.push(...((data ?? []) as RegistroRemoto[]))
      }
      return saida
    },

    async buscarLivroPorIsbn13(isbn13: string): Promise<RegistroRemoto | null> {
      const { data, error, status } = await supabase
        .from('books').select('*').eq('isbn_13', isbn13).is('deleted_at', null).limit(1)
      if (error) throw erroDe(error, status)
      return ((data ?? [])[0] as RegistroRemoto | undefined) ?? null
    },

    async enviarFoto(path: string, blob: Blob): Promise<void> {
      const { error } = await supabase.storage.from('fotos-notas').upload(path, blob, {
        upsert: true,
        contentType: blob.type || 'image/webp',
      })
      if (error) {
        const status = (error as { status?: number; statusCode?: string | number }).status
          ?? Number((error as { statusCode?: string | number }).statusCode ?? NaN)
        const statusOk = Number.isFinite(status) ? Number(status) : null
        const rede = statusOk === null && (typeof navigator !== 'undefined' && !navigator.onLine)
        // Storage: 403 = RLS (definitivo), 413 = arquivo grande demais (definitivo)
        const codigo = statusOk === 403 ? '42501' : statusOk === 413 || statusOk === 415 ? '22023' : null
        throw new ErroRemoto(error.message, { codigo, status: statusOk, rede })
      }
    },
  }
}
