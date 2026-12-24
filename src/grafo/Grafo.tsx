import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { db } from '../dados/db'
import { corDoLivro, gerarEntradaDeTeste, montarGrafo, type EntradaGrafo, type NoGrafo } from './dados'

const VisaoGrafo = lazy(() => import('./VisaoGrafo'))

function useMovimentoReduzido(): boolean {
  const consulta = '(prefers-reduced-motion: reduce)'
  const [reduzir, setReduzir] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(consulta).matches)
  useEffect(() => {
    const mq = matchMedia(consulta)
    const ao = () => setReduzir(mq.matches)
    mq.addEventListener('change', ao)
    return () => mq.removeEventListener('change', ao)
  }, [])
  return reduzir
}

/** Todos os dados do grafo, do Dexie (ou sintéticos: ?teste=500, só em dev/e2e). */
function useEntrada(): EntradaGrafo | undefined {
  const [params] = useSearchParams()
  // Dados sintéticos só em desenvolvimento e no build de e2e; em produção o parâmetro é ignorado.
  const teste = import.meta.env.DEV || import.meta.env.VITE_E2E === '1' ? Number(params.get('teste') ?? 0) : 0
  const real = useLiveQuery(async () => {
    if (teste) return null
    const [livros, capitulos, notas, ligacoes] = await Promise.all([
      db.books.toArray(), db.chapters.toArray(), db.notes.toArray(), db.note_links.toArray(),
    ])
    return { livros, capitulos, notas, ligacoes }
  }, [teste])
  const sintetica = useMemo(() => (teste ? gerarEntradaDeTeste(teste, Math.round(teste * 1.6)) : null), [teste])
  return sintetica ?? real ?? undefined
}

function caminhoDoNo(n: NoGrafo): string {
  return n.tipo === 'nota' ? `/nota/${n.ref}` : `/livro/${n.livroId}`
}

function PainelGrafo({ livroFixo }: { livroFixo?: string }) {
  const entrada = useEntrada()
  const reduzir = useMovimentoReduzido()
  const navegar = useNavigate()
  const [livroEscolhido, setLivroEscolhido] = useState<string>('')
  const [ocultos, setOcultos] = useState<Set<string>>(new Set())
  const livroId = livroFixo ?? (livroEscolhido || null)

  const livros = useMemo(
    () => (entrada?.livros ?? []).filter((l) => !l.deleted_at).sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR')),
    [entrada],
  )
  const comNotas = useMemo(() => {
    const s = new Set<string>()
    for (const n of entrada?.notas ?? []) if (!n.deleted_at) s.add(n.book_id)
    return s
  }, [entrada])

  const dados = useMemo(
    () => (entrada ? montarGrafo(entrada, { livroId, ocultos: livroId ? undefined : ocultos }) : null),
    [entrada, livroId, ocultos],
  )
  const abrir = useCallback((n: NoGrafo) => navegar(caminhoDoNo(n)), [navegar])

  const alternar = (id: string) => setOcultos((s) => {
    const novo = new Set(s)
    if (novo.has(id)) novo.delete(id); else novo.add(id)
    return novo
  })

  const livroAtual = livroFixo ? livros.find((l) => l.id === livroFixo) : undefined

  return (
    <div className="px-5 pt-[calc(env(safe-area-inset-top)+20px)] md:px-10 md:pt-8 flex flex-col gap-4 h-[calc(100dvh-var(--barra-inferior-altura)-env(safe-area-inset-bottom)-24px)] md:h-dvh md:pb-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {livroFixo && (
            <Link to={`/livro/${livroFixo}`} className="min-h-toque inline-flex items-center gap-1 text-texto-suave hover:text-texto -ml-1 px-1">
              <span aria-hidden>‹</span> {livroAtual?.titulo ?? 'Livro'}
            </Link>
          )}
          <h1 className="titulo-grande">Grafo</h1>
        </div>
        {!livroFixo && livros.length > 0 && (
          <label className="flex flex-col gap-1 text-sm text-texto-suave min-w-0 max-w-full md:max-w-sm">
            Mostrar
            <select value={livroEscolhido} onChange={(e) => setLivroEscolhido(e.target.value)}
              className="min-h-toque w-full max-w-full truncate rounded-full bg-black/40 border border-white/15 px-4 text-texto">
              <option value="">Biblioteca inteira</option>
              {livros.map((l) => <option key={l.id} value={l.id}>{l.titulo}</option>)}
            </select>
          </label>
        )}
      </header>

      {!livroId && livros.filter((l) => comNotas.has(l.id)).length > 1 && (
        <div role="group" aria-label="Filtrar por livro" className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
          {livros.filter((l) => comNotas.has(l.id)).map((l) => {
            const ativo = !ocultos.has(l.id)
            return (
              <button key={l.id} type="button" aria-pressed={ativo} onClick={() => alternar(l.id)}
                className={`shrink-0 min-h-toque px-4 rounded-full text-sm font-medium flex items-center gap-2 border transition ${ativo ? 'border-white/30 bg-white/10 text-texto' : 'border-white/10 text-texto-suave line-through'}`}>
                <span aria-hidden className="size-2.5 rounded-full" style={{ background: corDoLivro(l) }} />
                <span className="max-w-48 truncate">{l.titulo}</span>
              </button>
            )
          })}
        </div>
      )}

      <div className="flex-1 min-h-64">
        {!dados ? (
          <div aria-busy="true" className="size-full rounded-g bg-white/5" />
        ) : dados.nodes.length === 0 ? (
          <section className="vidro rounded-g p-8 text-center flex flex-col gap-2 items-center justify-center h-full">
            <p className="font-semibold">Nenhuma nota para mostrar</p>
            <p className="text-texto-suave max-w-md">Crie notas e ligue umas às outras digitando <kbd className="px-1 rounded bg-white/10">[[</kbd> no comentário. Cada nota vira um ponto aqui.</p>
          </section>
        ) : (
          <Suspense fallback={<div aria-busy="true" className="size-full rounded-g bg-white/5" />}>
            <VisaoGrafo dados={dados} reduzirMovimento={reduzir} onAbrir={abrir} />
          </Suspense>
        )}
      </div>
    </div>
  )
}

/** Rota /grafo: biblioteca inteira, com filtro por livro e opção de ver um livro só. */
export function Grafo() {
  return <PainelGrafo />
}

/** Rota /livro/:id/grafo: só as notas desse livro. */
export function GrafoDoLivro() {
  const { id = '' } = useParams()
  return <PainelGrafo livroFixo={id} />
}
