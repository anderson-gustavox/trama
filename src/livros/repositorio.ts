import { db, salvar } from '../dados/db'
import type { Livro } from '../dados/tipos'
import { extrairCorDaUrl } from '../tema/cor'
import { urlCapaComCors } from './busca/fontes'
import { copiarCapaParaNuvem } from './busca/capaNuvem'

/** Livro já existe na biblioteca? (por ISBN-13/10, ou título igual quando sem ISBN) */
export async function acharDuplicado(d: { isbn_13: string | null; isbn_10: string | null; titulo: string }): Promise<Livro | undefined> {
  const vivos = (l: Livro) => !l.deleted_at
  if (d.isbn_13) {
    const l = await db.books.where('isbn_13').equals(d.isbn_13).filter(vivos).first()
    if (l) return l
  }
  if (d.isbn_10) {
    const l = await db.books.where('isbn_10').equals(d.isbn_10).filter(vivos).first()
    if (l) return l
  }
  const t = d.titulo.trim().toLowerCase()
  if (!t) return undefined
  return db.books.filter((l) => vivos(l) && l.titulo.trim().toLowerCase() === t).first()
}

/**
 * Em segundo plano: copia a capa para o bucket `capas` (função copiar-capa) e extrai a cor.
 * Se a cópia der certo, o livro passa a usar a URL do bucket (estável e com CORS).
 * Sem a função publicada, extrai a cor pelo proxy público de imagens.
 */
export async function atualizarCorDaCapa(userId: string, livro: Livro): Promise<void> {
  const original = livro.capa_url
  if (!original) return
  const ehRemota = /^https?:/.test(original)
  const copia = ehRemota && !original.includes('/storage/v1/object/public/capas/')
    ? await copiarCapaParaNuvem(original, livro.isbn_13)
    : null
  const cor = await extrairCorDaUrl(copia ?? (ehRemota ? urlCapaComCors(original) : original))
  const atual = await db.books.get(livro.id)
  if (!atual || atual.capa_url !== original) return // usuário trocou a capa nesse meio tempo
  const capa_url = copia ?? original
  const cor_principal = cor ?? atual.cor_principal
  if (capa_url !== atual.capa_url || cor_principal !== atual.cor_principal) {
    await salvar(db, 'books', userId, { ...atual, capa_url, cor_principal })
  }
}
