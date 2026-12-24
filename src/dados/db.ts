import Dexie, { type EntityTable } from 'dexie'
import type {
  Base, Capitulo, ConflitoNota, ItemFila, LigacaoNota, Livro, NomeTabela, Nota, RegistroLeitura, Tabelas,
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
  }
}

export const db = new BancoTrama()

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
  return banco.transaction('rw', tbl, banco.fila_sync, async () => {
    const id = dados.id ?? crypto.randomUUID()
    const existente = await tbl.get(id)
    const registro = {
      ...existente,
      ...dados,
      id,
      user_id: userId,
      created_at: existente?.created_at ?? agora,
      updated_at: agora,
      deleted_at: (dados as Partial<Base>).deleted_at ?? existente?.deleted_at ?? null,
    } as Tabelas[N]
    await tbl.put(registro)
    await enfileirar(banco, tabela, id, agora)
    return registro
  })
}

/** Exclusão lógica: preenche deleted_at para que chegue aos outros aparelhos. */
export async function excluir(banco: BancoTrama, tabela: NomeTabela, id: string): Promise<void> {
  const agora = new Date().toISOString()
  const tbl = banco.table<Base, string>(tabela)
  await banco.transaction('rw', tbl, banco.fila_sync, async () => {
    const n = await tbl.update(id, { deleted_at: agora, updated_at: agora })
    if (n) await enfileirar(banco, tabela, id, agora)
  })
}

/** Um item por registro: se já está na fila, não duplica (o envio lê o estado atual). */
async function enfileirar(banco: BancoTrama, tabela: NomeTabela, id: string, agora: string) {
  const jaNaFila = await banco.fila_sync.where('[tabela+registro_id]').equals([tabela, id]).first()
  if (!jaNaFila) {
    await banco.fila_sync.add({ tabela, registro_id: id, enfileirado_em: agora, tentativas: 0, ultimo_erro: null })
  }
}
