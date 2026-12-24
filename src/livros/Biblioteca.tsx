import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useSearchParams } from 'react-router'
import { db } from '../dados/db'
import type { Livro, StatusLivro } from '../dados/tipos'
import { useSessao } from '../auth/sessao'
import { useSair } from '../app/useSair'
import { IndicadorSync } from '../sync'
import { calcularProgresso } from '../progresso/calculo'
import { Capa } from './Capa'
import { STATUS } from './FormLivro'

const FILTROS: Array<{ valor: StatusLivro | 'todos'; rotulo: string }> = [{ valor: 'todos', rotulo: 'Todos' }, ...STATUS]

export function Biblioteca() {
  const { sessao } = useSessao()
  const sair = useSair()
  const nome = (sessao?.user.user_metadata?.full_name as string | undefined)?.split(' ')[0]
  const [params, setParams] = useSearchParams()
  const filtro = (params.get('filtro') as StatusLivro | 'todos' | null) ?? 'todos'

  const livros = useLiveQuery(
    () => db.books.filter((l) => !l.deleted_at).toArray().then((ls) => ls.sort((a, b) => b.updated_at.localeCompare(a.updated_at))),
    [],
  )
  const registros = useLiveQuery(() => db.reading_logs.filter((r) => !r.deleted_at).toArray(), [])
  const visiveis = livros?.filter((l) => filtro === 'todos' || l.status === filtro)

  return (
    <div className="px-5 pt-[calc(env(safe-area-inset-top)+24px)] md:px-10 md:pt-10 max-w-6xl">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 mb-6">
        <div>
          <p className="text-texto-suave">{nome ? `Olá, ${nome}` : 'Olá'}</p>
          <h1 className="titulo-grande">Biblioteca</h1>
        </div>
        <div className="md:hidden ml-auto flex items-center gap-1">
          <IndicadorSync />
          <Link to="/conta" aria-label="Conta e exportação" className="min-h-toque min-w-toque flex items-center justify-center rounded-full text-texto-suave hover:bg-white/10">
            <svg aria-hidden viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>
          </Link>
          <button type="button" onClick={sair} className="min-h-toque min-w-toque px-3 text-sm text-texto-suave">Sair</button>
        </div>
      </header>

      <div role="group" aria-label="Filtrar por situação" className="flex gap-2 overflow-x-auto pb-2 mb-4 -mx-5 px-5 md:mx-0 md:px-0">
        {FILTROS.map((f) => (
          <button key={f.valor} type="button" aria-pressed={filtro === f.valor}
            onClick={() => setParams(f.valor === 'todos' ? {} : { filtro: f.valor }, { replace: true })}
            className={`shrink-0 min-h-toque px-4 rounded-full text-sm font-medium border transition ${filtro === f.valor ? 'bg-white text-black border-white' : 'border-white/20 text-texto'}`}>
            {f.rotulo}
          </button>
        ))}
      </div>

      {livros && livros.length === 0 && (
        <section className="vidro rounded-g p-8 text-center">
          <p className="text-lg font-semibold mb-1">Nenhum livro ainda</p>
          <p className="text-texto-suave mb-5">Cadastre pelo código de barras, ISBN ou busca.</p>
          <Link to="/adicionar/livro" className="inline-flex min-h-toque items-center px-6 rounded-full bg-destaque-forte text-white font-semibold">Adicionar livro</Link>
        </section>
      )}
      {livros && livros.length > 0 && visiveis?.length === 0 && (
        <section className="vidro rounded-g p-6 text-center">
          <p className="font-semibold mb-1">
            {filtro === 'lendo' ? 'Nenhum livro em leitura agora' : filtro === 'lido' ? 'Nenhum livro terminado ainda' : 'Nenhum livro na lista de quero ler'}
          </p>
          <p className="text-texto-suave mb-4">
            {filtro === 'quero_ler' ? 'Guarde aqui os próximos livros que quer ler.' : 'Mude a situação de um livro na página dele, ou veja todos.'}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <button type="button" onClick={() => setParams({}, { replace: true })}
              className="min-h-toque px-5 rounded-full border border-white/20 hover:bg-white/5">Ver todos</button>
            <Link to="/adicionar/livro" className="inline-flex min-h-toque items-center px-5 rounded-full bg-destaque-forte text-white font-semibold">Adicionar livro</Link>
          </div>
        </section>
      )}

      <ul className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-x-4 gap-y-6">
        {visiveis?.map((l) => <ItemLivro key={l.id} livro={l} percentual={percentualDe(l, registros)} />)}
      </ul>
    </div>
  )
}

function percentualDe(l: Livro, registros: Array<import('../dados/tipos').RegistroLeitura> | undefined): number | null {
  if (l.status === 'lido') return 100
  if (!registros) return null
  return calcularProgresso(l, registros.filter((r) => r.book_id === l.id)).percentual
}

function ItemLivro({ livro, percentual }: { livro: Livro; percentual: number | null }) {
  return (
    <li>
      {/* Nome acessível = texto visível (título, autor) + percentual; a capa repetiria o título */}
      <Link to={`/livro/${livro.id}`} className="block group">
        <div aria-hidden><Capa livro={livro} className="group-active:scale-[0.97] transition-transform" /></div>
        {livro.status === 'lendo' && percentual !== null && (
          <div className="mt-2 h-1 rounded-full bg-white/15 overflow-hidden" aria-hidden>
            <div className="h-full bg-white rounded-full" style={{ width: `${percentual}%` }} />
          </div>
        )}
        <p className="mt-2 text-sm font-semibold leading-tight line-clamp-2 [overflow-wrap:anywhere]">{livro.titulo}</p>
        <p className="text-xs text-texto-suave truncate">{livro.autores.join(', ')}</p>
        {percentual !== null && <span className="sr-only">, {Math.round(percentual)}% lido</span>}
      </Link>
    </li>
  )
}
