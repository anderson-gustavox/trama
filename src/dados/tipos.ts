/**
 * Campos comuns a todas as tabelas (espelham o Postgres).
 * Timestamps em ISO 8601 UTC gerados por `toISOString()` ("...Z", milissegundos).
 * O Postgres devolve "+00:00" e até microssegundos: normalize com
 * `new Date(x).toISOString()` ao receber do servidor antes de comparar strings.
 */
export interface Base {
  id: string
  user_id: string
  created_at: string
  updated_at: string
  deleted_at: string | null
  /** Relógio do servidor (trigger). Só para o cursor do pull; o cliente nunca envia. */
  sincronizado_em?: string
}

export type StatusLivro = 'quero_ler' | 'lendo' | 'lido'

export interface Livro extends Base {
  isbn_10: string | null
  isbn_13: string | null
  titulo: string
  autores: string[]
  editora: string | null
  total_paginas: number | null
  capa_url: string | null
  cor_principal: string | null
  status: StatusLivro
  iniciado_em: string | null
  terminado_em: string | null
}

export interface Capitulo extends Base {
  book_id: string
  numero: number | null
  titulo: string | null
  ordem: number | null
}

export interface RegistroLeitura extends Base {
  book_id: string
  data: string // AAAA-MM-DD
  /** null = não informada (o registro diz só "parei na página X") */
  pagina_inicial: number | null
  pagina_final: number
}

export interface Nota extends Base {
  book_id: string
  chapter_id: string | null
  pagina: number | null
  trecho: string | null
  /** Markdown; ligações no formato [[nota:UUID]], [[capitulo:UUID]], [[livro:UUID]] */
  comentario: string | null
  foto_path: string | null
}

export interface LigacaoNota extends Base {
  origem_note_id: string
  destino_book_id: string
  destino_chapter_id: string | null
  destino_note_id: string | null
}

export interface ConflitoNota extends Base {
  note_id: string
  trecho: string | null
  comentario: string | null
  versao_original: unknown // jsonb, pode ser null
  detectado_em: string
}

/** Nome da tabela no Supabase → tipo do registro */
export interface Tabelas {
  books: Livro
  chapters: Capitulo
  reading_logs: RegistroLeitura
  notes: Nota
  note_links: LigacaoNota
  note_conflicts: ConflitoNota
}
export type NomeTabela = keyof Tabelas

/** Ordem de envio ao Supabase (respeita as chaves estrangeiras). */
export const ORDEM_SYNC: NomeTabela[] = [
  'books', 'chapters', 'notes', 'reading_logs', 'note_links', 'note_conflicts',
]

/** Item da fila de envio (outbox). Consumida na Fase 2. */
export interface ItemFila {
  seq?: number
  tabela: NomeTabela
  registro_id: string
  enfileirado_em: string
  tentativas: number
  ultimo_erro: string | null
}

/** Última versão do servidor conhecida pelo aparelho (tabela `bases` do Dexie). */
export interface BaseServidor {
  tabela: NomeTabela
  id: string
  updated_at: string
  /** Só para notas: conteúdo da base, para comparar em conflitos. */
  trecho?: string | null
  comentario?: string | null
}

/** Foto de nota guardada no aparelho (tabela `fotos` do Dexie). */
export interface FotoLocal {
  /** `${user_id}/${note_id}.webp`, igual a `notes.foto_path` */
  path: string
  blob: Blob
  /** 0 = pendente de envio; 1 = já está no bucket 'fotos-notas' */
  enviada: 0 | 1
  criada_em: string
}
