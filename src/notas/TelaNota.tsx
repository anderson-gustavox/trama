import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate, useParams } from 'react-router'
import { db, excluir, urlDaFoto } from '../dados/db'
import { ConflitosNota } from '../sync'
import { CitadaEm } from '../ligacoes/CitadaEm'
import { nomeDoCapitulo } from './agrupar'
import { EditorComentario } from './EditorComentario'
import { FormularioNota } from './FormularioNota'
import './notas.css'
import { useTitulo } from '../app/titulo'

function FotoDaNota({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let ativo = true
    let criada: string | null = null
    urlDaFoto(db, path).then((u) => {
      if (u?.startsWith('blob:')) criada = u
      if (ativo) setUrl(u)
      else if (criada) URL.revokeObjectURL(criada)
    })
    return () => { ativo = false; if (criada) URL.revokeObjectURL(criada) }
  }, [path])
  if (!url) return null
  return (
    <details className="vidro rounded-m overflow-hidden">
      <summary className="min-h-toque px-4 flex items-center cursor-pointer text-texto-suave">Ver foto do trecho</summary>
      <img src={url} alt="Foto do trecho no livro" className="w-full" />
    </details>
  )
}

/** Rota /nota/:id: ver e editar. */
export function TelaNota() {
  const { id = '' } = useParams()
  const navegar = useNavigate()
  const [editando, setEditando] = useState(false)

  const dados = useLiveQuery(async () => {
    const nota = await db.notes.get(id)
    if (!nota) return { nota: null }
    const [livro, capitulo] = await Promise.all([
      db.books.get(nota.book_id),
      nota.chapter_id ? db.chapters.get(nota.chapter_id) : undefined,
    ])
    return { nota, livro, capitulo }
  }, [id])
  const livroDaNota = dados && 'livro' in dados ? dados.livro : undefined
  useTitulo(livroDaNota ? `Nota de ${livroDaNota.titulo}` : null)

  if (!dados) return <div aria-busy="true" className="min-h-dvh" />
  const { nota } = dados
  if (!nota || nota.deleted_at) {
    return (
      <div className="p-10 text-center">
        <p className="mb-4">Nota não encontrada.</p>
        <Link to="/" className="underline min-h-toque inline-flex items-center">Voltar para a biblioteca</Link>
      </div>
    )
  }
  const { livro, capitulo } = dados as Required<typeof dados>

  const apagar = async () => {
    if (!confirm('Excluir esta nota?')) return
    await excluir(db, 'notes', nota.id)
    navegar(`/livro/${nota.book_id}`, { replace: true })
  }

  return (
    <article className="px-5 pt-[calc(env(safe-area-inset-top)+20px)] md:px-10 md:pt-10 max-w-3xl mx-auto pb-10">
      <Link to={`/livro/${nota.book_id}`} className="min-h-toque inline-flex items-center gap-1 text-texto-suave hover:text-texto -ml-1 px-1">
        <span aria-hidden>‹</span> {livro?.titulo ?? 'Livro'}
      </Link>

      <header className="mt-2 mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="titulo-grande">{editando ? 'Editar nota' : 'Nota'}</h1>
          <p className="text-texto-suave mt-1">
            {[capitulo && !capitulo.deleted_at ? nomeDoCapitulo(capitulo) : null, nota.pagina != null ? `página ${nota.pagina}` : null]
              .filter(Boolean).join(' · ') || 'Sem capítulo'}
          </p>
        </div>
        {!editando && (
          <div className="flex gap-2">
            <button type="button" onClick={apagar} className="vidro min-h-toque px-4 rounded-full text-perigo font-semibold">Excluir</button>
            <button type="button" onClick={() => setEditando(true)} className="min-h-toque px-5 rounded-full bg-white text-black font-semibold">Editar</button>
          </div>
        )}
      </header>

      {/* Versões perdidas em edições simultâneas (Fase 2): nenhum texto some */}
      <div className="mb-6 empty:hidden"><ConflitosNota noteId={nota.id} /></div>

      {editando ? (
        <FormularioNota bookId={nota.book_id} nota={nota} onSalvo={() => setEditando(false)} onCancelar={() => setEditando(false)} />
      ) : (
        <div className="flex flex-col gap-6">
          {nota.trecho && (
            <section aria-label="Trecho do livro">
              <h2 className="text-sm font-medium text-texto-suave mb-2">Trecho do livro</h2>
              <blockquote className="trecho-livro text-lg">{nota.trecho}</blockquote>
            </section>
          )}
          {nota.comentario && (
            <section aria-label="Por que destaquei" className="vidro rounded-g p-5 md:p-8">
              <h2 className="text-sm font-medium text-texto-suave mb-3">Por que destaquei</h2>
              <EditorComentario valor={nota.comentario} editavel={false} />
            </section>
          )}
          {nota.foto_path && <FotoDaNota path={nota.foto_path} />}
          <CitadaEm noteId={nota.id} />
          <SemCitacoes noteId={nota.id} bookId={nota.book_id} />
        </div>
      )}
    </article>
  )
}

/** Estado vazio de "Citada em" (o componente CitadaEm some quando não há citações). */
function SemCitacoes({ noteId, bookId }: { noteId: string; bookId: string }) {
  const total = useLiveQuery(async () => {
    const ligacoes = await db.note_links.where('destino_note_id').equals(noteId).filter((l) => !l.deleted_at).toArray()
    if (!ligacoes.length) return 0
    const origens = await db.notes.bulkGet(ligacoes.map((l) => l.origem_note_id))
    return origens.filter((n) => n && !n.deleted_at).length
  }, [noteId])
  if (total !== 0) return null
  return (
    <section aria-labelledby={`sem-citacoes-${noteId}`} className="rounded-g border border-dashed border-white/20 p-5">
      <h2 id={`sem-citacoes-${noteId}`} className="text-lg font-semibold mb-1">Citada em</h2>
      <p className="text-texto-suave mb-3">Nenhuma nota liga para esta ainda. Em outra nota, digite <kbd>[[</kbd> e escolha esta.</p>
      <Link to={`/livro/${bookId}/nota/nova?modo=texto`}
        className="inline-flex min-h-toque items-center px-5 rounded-full border border-white/25 hover:bg-white/5">Escrever nota ligada</Link>
    </section>
  )
}
