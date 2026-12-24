import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router'
import { db } from '../dados/db'
import { agruparPorCapitulo, nomeDoCapitulo } from './agrupar'
import { markdownParaTextoPuro } from './markdown'
import './notas.css'

/** Notas do livro agrupadas por capítulo (na ordem dos capítulos; "Sem capítulo" no fim). */
export function NotasDoLivro({ bookId }: { bookId: string }) {
  const dados = useLiveQuery(async () => {
    const [notas, capitulos] = await Promise.all([
      db.notes.where('book_id').equals(bookId).toArray(),
      db.chapters.where('book_id').equals(bookId).toArray(),
    ])
    return agruparPorCapitulo(notas, capitulos)
  }, [bookId])

  if (!dados) return <div aria-busy="true" className="min-h-24" />

  if (!dados.length) {
    return (
      <div className="vidro rounded-g p-6 text-center">
        <p className="font-semibold mb-1">Nenhuma nota ainda</p>
        <p className="text-texto-suave">Fotografe um trecho ou escreva o que pensou durante a leitura.</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-8">
      {dados.map(({ capitulo, notas }) => {
        const titulo = nomeDoCapitulo(capitulo)
        const idTitulo = `cap-${capitulo?.id ?? 'sem'}`
        return (
          <section key={capitulo?.id ?? 'sem-capitulo'} aria-labelledby={idTitulo}>
            <h3 id={idTitulo} className="text-lg font-semibold mb-3 flex items-baseline gap-2">
              {titulo}
              <span className="text-sm font-normal text-texto-suave">{notas.length} {notas.length === 1 ? 'nota' : 'notas'}</span>
            </h3>
            <ul className="grid gap-3 md:grid-cols-2">
              {notas.map((n) => {
                const comentario = markdownParaTextoPuro(n.comentario)
                return (
                  <li key={n.id}>
                    <Link to={`/nota/${n.id}`}
                      className="vidro rounded-m p-4 flex flex-col gap-3 h-full min-h-toque hover:brightness-110 transition">
                      {n.trecho && <blockquote className="trecho-livro line-clamp-5 text-[0.95rem]">{n.trecho}</blockquote>}
                      {comentario && <p className="line-clamp-3 whitespace-pre-line">{comentario}</p>}
                      <span className="mt-auto flex gap-3 text-sm text-texto-suave">
                        {n.pagina != null && <span>p. {n.pagina}</span>}
                        {n.foto_path && <span aria-label="Tem foto">📷</span>}
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
