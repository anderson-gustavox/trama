import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { db } from '../dados/db'
import type { Nota } from '../dados/tipos'
import { FluxoFoto } from './FluxoFoto'
import { FormularioNota } from './FormularioNota'
import { useTitulo } from '../app/titulo'

/** Rota /livro/:bookId/nota/nova?modo=foto|texto */
export function NovaNota() {
  const { bookId = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const modo = params.get('modo') === 'foto' ? 'foto' : 'texto'
  const navegar = useNavigate()
  const livro = useLiveQuery(() => db.books.get(bookId), [bookId])

  useTitulo(livro && !livro.deleted_at ? `Nova nota · ${livro.titulo}` : null)

  const voltar = () => navegar(`/livro/${bookId}`)
  const salvo = (n: Nota) => navegar(`/nota/${n.id}`, { replace: true })

  if (livro === undefined) return <div aria-busy="true" className="min-h-dvh" />
  if (!livro || livro.deleted_at) {
    return (
      <div className="p-10 text-center">
        <p className="mb-4">Livro não encontrado.</p>
        <Link to="/" className="underline min-h-toque inline-flex items-center">Voltar para a biblioteca</Link>
      </div>
    )
  }

  return (
    <div className="px-5 pt-[calc(env(safe-area-inset-top)+20px)] md:px-10 md:pt-10 max-w-3xl mx-auto pb-10">
      <Link to={`/livro/${bookId}`} className="min-h-toque inline-flex items-center gap-1 text-texto-suave hover:text-texto -ml-1 px-1">
        <span aria-hidden>‹</span> {livro.titulo}
      </Link>
      <header className="flex flex-wrap items-end justify-between gap-3 mt-2 mb-6">
        <h1 className="titulo-grande">Nova nota</h1>
        <div className="vidro rounded-full p-1 flex" role="tablist" aria-label="Como criar a nota">
          {(['foto', 'texto'] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={modo === m}
              onClick={() => setParams({ modo: m }, { replace: true })}
              className={`min-h-toque px-4 rounded-full text-sm font-semibold ${modo === m ? 'bg-white text-black' : 'text-texto'}`}>
              {m === 'foto' ? '📷 Foto' : 'Escrever'}
            </button>
          ))}
        </div>
      </header>

      {modo === 'foto'
        ? <FluxoFoto bookId={bookId} onSalvo={salvo} onCancelar={voltar} />
        : <FormularioNota bookId={bookId} onSalvo={salvo} onCancelar={voltar} />}
    </div>
  )
}
