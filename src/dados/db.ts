import Dexie, { type EntityTable } from 'dexie'
import { supabase } from '../auth/supabase'
import type {
  Base, BaseServidor, Capitulo, ConflitoNota, FotoLocal, ItemFila, LigacaoNota, Livro, NomeTabela, Nota,
  RegistroLeitura, Tabelas,
} from './tipos'

/** Banco local: é a fonte de dados da interface. O Supabase só é acessado pela sincronização. */
export class BancoTrama extends Dexie {
  books!: EntityTable<Livro, 'id'>
  chapters!: EntityTable<Capitulo, 'id'>
  reading_logs!: EntityTable<RegistroLeitura, 'id'>
  notes!: EntityTable<Nota, 'id'>
  note_links!: EntityTable<LigacaoNota, 'id'>
  note_conflicts!: EntityTable<ConflitoNota, 'id'>
  fila_sync!: EntityTable<ItemFila, 'seq'>
  meta!: EntityTable<{ chave: string; valor: unknown }, 'chave'>
  /** Última versão do servidor conhecida por registro (detecção de conflito). */
  bases!: Dexie.Table<BaseServidor, [NomeTabela, string]>
  /** Fotos das notas: guardadas no aparelho e enviadas ao bucket 'fotos-notas'. */
  fotos!: EntityTable<FotoLocal, 'path'>

  constructor(nome = 'trama') {
    super(nome)
    this.version(1).stores({
      books: 'id, user_id, status, isbn_13, isbn_10, updated_at',
      chapters: 'id, book_id, [book_id+ordem], updated_at',
      reading_logs: 'id, book_id, [book_id+data], updated_at',
      notes: 'id, book_id, chapter_id, updated_at',
      note_links: 'id, origem_note_id, destino_book_id, destino_chapter_id, destino_note_id, updated_at',
      note_conflicts: 'id, note_id, updated_at',
      fila_sync: '++seq, [tabela+registro_id]',
      meta: 'chave',
    })
    this.version(2).stores({
      bases: '[tabela+id]',
      fotos: 'path, enviada',
    })
  }
}

export const db = new BancoTrama()

// ------------------------------------------------------------------ aviso de alteração
// A sincronização se inscreve aqui (debounce). Evita import circular db ↔ sync.
type Ouvinte = () => void
const ouvintes = new Set<Ouvinte>()

/** Inscreve uma função chamada depois de cada `salvar`/`excluir`/`salvarFotoLocal`. Retorna o cancelamento. */
export function aoAlterar(fn: Ouvinte): () => void {
  ouvintes.add(fn)
  return () => { ouvintes.delete(fn) }
}

function avisar() {
  for (const fn of ouvintes) {
    try { fn() } catch { /* ouvinte com erro não afeta a gravação */ }
  }
}

// ------------------------------------------------------------------ escrita local
type NovoRegistro<T extends Base> = Omit<T, keyof Base> & Partial<Pick<Base, 'id'>>

/**
 * Grava um registro localmente e o coloca na fila de envio, numa transação só.
 * Toda escrita da interface deve passar por aqui (ou por `excluir`).
 */
export async function salvar<N extends NomeTabela>(
  banco: BancoTrama,
  tabela: N,
  userId: string,
  dados: NovoRegistro<Tabelas[N]> | Tabelas[N],
): Promise<Tabelas[N]> {
  const agora = new Date().toISOString()
  const tbl = banco.table<Tabelas[N], string>(tabela)
  const registro = await banco.transaction('rw', tbl, banco.fila_sync, async () => {
    const id = dados.id ?? crypto.randomUUID()
    const existente = await tbl.get(id)
    const reg = {
      ...existente,
      ...dados,
      id,
      user_id: userId,
      created_at: existente?.created_at ?? agora,
      updated_at: agora,
      deleted_at: (dados as Partial<Base>).deleted_at ?? existente?.deleted_at ?? null,
    } as Tabelas[N]
    await tbl.put(reg)
    await enfileirar(banco, tabela, id, agora)
    return reg
  })
  avisar()
  return registro
}

/**
 * Altera só alguns campos de um registro existente, lendo o estado atual DENTRO
 * da transação. Use em tarefas de segundo plano (ex.: cor da capa) para não
 * sobrescrever uma edição feita enquanto a tarefa rodava. Retorna null se o
 * registro não existir ou se `condicao` recusar o estado atual.
 */
export async function atualizarCampos<N extends NomeTabela>(
  banco: BancoTrama,
  tabela: N,
  id: string,
  campos: Partial<Omit<Tabelas[N], keyof Base>>,
  condicao?: (atual: Tabelas[N]) => boolean,
): Promise<Tabelas[N] | null> {
  const agora = new Date().toISOString()
  const tbl = banco.table<Tabelas[N], string>(tabela)
  const r = await banco.transaction('rw', tbl, banco.fila_sync, async () => {
    const atual = await tbl.get(id)
    if (!atual || (condicao && !condicao(atual))) return null
    const novo = { ...atual, ...campos, updated_at: agora } as Tabelas[N]
    await tbl.put(novo)
    await enfileirar(banco, tabela, id, agora)
    return novo
  })
  if (r) avisar()
  return r
}

/** Exclusão lógica: preenche deleted_at para que chegue aos outros aparelhos. */
export async function excluir(banco: BancoTrama, tabela: NomeTabela, id: string): Promise<void> {
  const agora = new Date().toISOString()
  const tbl = banco.table<Base, string>(tabela)
  const n = await banco.transaction('rw', tbl, banco.fila_sync, async () => {
    const alterados = await tbl.update(id, { deleted_at: agora, updated_at: agora })
    if (alterados) await enfileirar(banco, tabela, id, agora)
    return alterados
  })
  if (n) avisar()
}

/**
 * Um item por registro: se já está na fila, não duplica (o envio lê o estado atual).
 * Uma nova edição zera as tentativas e o erro: o registro mudou, vale tentar de novo.
 */
async function enfileirar(banco: BancoTrama, tabela: NomeTabela, id: string, agora: string) {
  const jaNaFila = await banco.fila_sync.where('[tabela+registro_id]').equals([tabela, id]).first()
  if (!jaNaFila) {
    await banco.fila_sync.add({ tabela, registro_id: id, enfileirado_em: agora, tentativas: 0, ultimo_erro: null })
  } else if (jaNaFila.tentativas || jaNaFila.ultimo_erro) {
    await banco.fila_sync.update(jaNaFila.seq!, { tentativas: 0, ultimo_erro: null })
  }
}

// ------------------------------------------------------------------ fotos
/**
 * Guarda a foto de uma nota no aparelho, marcada para envio.
 * `path` deve ser `${user_id}/${note_id}.webp` (o mesmo valor de `notes.foto_path`).
 */
export async function salvarFotoLocal(banco: BancoTrama, path: string, blob: Blob): Promise<void> {
  await banco.fotos.put({ path, blob, enviada: 0, criada_em: new Date().toISOString() })
  avisar()
}

/** Busca uma URL assinada no Supabase. Substituível nos testes. */
export type ResolvedorUrlRemota = (path: string) => Promise<string | null>

let resolvedorRemoto: ResolvedorUrlRemota = async (path) => {
  if (!supabase) return null
  const { data, error } = await supabase.storage.from('fotos-notas').createSignedUrl(path, 60 * 60)
  return error ? null : data.signedUrl
}

export function definirResolvedorUrlRemota(fn: ResolvedorUrlRemota) { resolvedorRemoto = fn }

/**
 * URL para exibir a foto: o blob local (URL.createObjectURL) ou, se a foto só existir
 * na nuvem, uma URL assinada (1 h) do bucket 'fotos-notas'. null se não houver foto.
 * Quem chamar deve liberar URLs `blob:` com URL.revokeObjectURL quando não precisar mais.
 */
export async function urlDaFoto(banco: BancoTrama, path: string): Promise<string | null> {
  const local = await banco.fotos.get(path)
  if (local) return URL.createObjectURL(local.blob)
  try {
    return await resolvedorRemoto(path)
  } catch {
    return null
  }
}
