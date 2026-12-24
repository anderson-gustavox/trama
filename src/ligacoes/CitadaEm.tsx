import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router'
import { db, type BancoTrama } from '../dados/db'
import type { Livro, Nota } from '../dados/tipos'
import { resumoDaNota } from './ligacoes'

export interface Citacao { nota: Nota; livro: Livro | undefined }

/** Notas vivas que apontam para `noteId` (ligações não excluídas), uma vez cada. */
export async function listarCitacoes(banco: BancoTrama, noteId: string): Promise<Citacao[]> {
  const links = (await banco.note_links.where('destino_note_id').equals(noteId).toArray()).filter((l) => !l.deleted_at)
  const origens = [...new Set(links.map((l) => l.origem_note_id))].filter((id) => id !== noteId)
  const notas = (await banco.notes.bulkGet(origens)).filter((n): n is Nota => !!n && !n.deleted_at)
  const livros = await banco.books.bulkGet([...new Set(notas.map((n) => n.book_id))])
  const porId = new Map(livros.filter((l): l is Livro => !!l).map((l) => [l.id, l]))
  return notas
    .map((nota) => ({ nota, livro: porId.get(nota.book_id) }))
    .sort((a, b) => (a.nota.updated_at < b.nota.updated_at ? 1 : -1))
}

/** "Citada em": quem aponta para esta nota. Não renderiza nada se ninguém apontar. */
export function CitadaEm({ noteId }: { noteId: string }) {
  const citacoes = useLiveQuery(() => listarCitacoes(db, noteId), [noteId], [])
  if (!citacoes.length) return null

  return (
    <section aria-labelledby={`citada-${noteId}`} className="flex flex-col gap-3">
      <h2 id={`citada-${noteId}`} className="text-lg font-semibold">
        Citada em <span className="text-sm font-normal text-texto-suave">{citacoes.length} {citacoes.length === 1 ? 'nota' : 'notas'}</span>
      </h2>
      <ul className="flex flex-col gap-2">
        {citacoes.map(({ nota, livro }) => (
          <li key={nota.id}>
            <Link to={`/nota/${nota.id}`} className="vidro rounded-m p-4 min-h-toque flex flex-col gap-1 hover:brightness-110 transition">
              <span className="line-clamp-2">{resumoDaNota(nota)}</span>
              <span className="text-sm text-texto-suave">
                {livro?.deleted_at ? `${livro.titulo} (removido)` : livro?.titulo ?? 'Livro desconhecido'}
                {nota.pagina != null && ` · p. ${nota.pagina}`}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
