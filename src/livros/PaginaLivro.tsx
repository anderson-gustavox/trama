import { useLiveQuery } from 'dexie-react-hooks'
import { motion } from 'motion/react'
import { useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { db, excluir, salvar } from '../dados/db'
import { useUserId } from '../auth/useUsuario'
import { calcularProgresso, dataLocal } from '../progresso/calculo'
import { RegistroRapido } from '../progresso/RegistroRapido'
import { corDeFundoLegivel, hexParaRgb } from '../tema/cor'
import { NotasDoLivro } from '../notas/NotasDoLivro'
import { Capa } from './Capa'
import { FormLivro, STATUS } from './FormLivro'
import { atualizarCorDaCapa } from './repositorio'
import { useTitulo } from '../app/titulo'

const fmtData = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' })
const fmtNum = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })

export function PaginaLivro() {
  const { id = '' } = useParams()
  const userId = useUserId()
  const navegar = useNavigate()
  const { hash } = useLocation()
  const [editando, setEditando] = useState(false)

  const livro = useLiveQuery(() => db.books.get(id), [id])
  const registros = useLiveQuery(
    () => db.reading_logs.where('book_id').equals(id).filter((r) => !r.deleted_at).toArray()
      .then((rs) => rs.sort((a, b) => b.data.localeCompare(a.data) || b.pagina_final - a.pagina_final)),
    [id],
  )
  useTitulo(livro && !livro.deleted_at ? livro.titulo : null)

  const fundo = useMemo(() => {
    const rgb = livro?.cor_principal ? hexParaRgb(livro.cor_principal) : null
    // 6:1 (e não 4,5:1) deixa margem para a capa desfocada por cima sem derrubar o contraste
    return corDeFundoLegivel(rgb ?? [60, 52, 120], 6).join(' ')
  }, [livro?.cor_principal])

  if (livro === undefined || registros === undefined) return <div aria-busy="true" className="min-h-dvh" />
  if (!livro || livro.deleted_at) {
    return (
      <div className="p-10 text-center">
        <p className="mb-4">Livro não encontrado.</p>
        <Link to="/" className="underline">Voltar para a biblioteca</Link>
      </div>
    )
  }

  const p = calcularProgresso(livro, registros)
  const apagar = async () => {
    if (!confirm(`Remover “${livro.titulo}” da biblioteca? As notas dele continuam guardadas.`)) return
    await excluir(db, 'books', livro.id)
    navegar('/', { replace: true })
  }

  return (
    <div className="relative min-h-dvh isolate" style={{ ['--cor-livro' as string]: fundo }}>
      {/* Fundo: cor da capa + capa desfocada */}
      <div aria-hidden className="fixed inset-0 -z-10 md:left-[240px] overflow-hidden" style={{ background: `rgb(${fundo})` }}>
        {livro.capa_url && (
          <img src={livro.capa_url} alt="" referrerPolicy="no-referrer"
            className="fundo-capa size-full object-cover scale-125 opacity-30" style={{ filter: 'blur(calc(var(--vidro-desfoque) * 2)) saturate(140%)' }} />
        )}
        <div className="absolute inset-0" style={{ background: `linear-gradient(180deg, rgb(${fundo} / 0.7), rgb(${fundo} / 0.9) 45%, rgb(11 11 16) 100%)` }} />
      </div>

      <div className="px-5 pt-[calc(env(safe-area-inset-top)+12px)] md:px-10 md:pt-8 max-w-3xl mx-auto md:mx-0">
        <nav className="flex justify-between mb-2">
          <Link to="/" aria-label="Voltar para a biblioteca" className="min-h-toque min-w-toque -ml-3 flex items-center justify-center rounded-full hover:bg-white/10">
            <svg aria-hidden viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="m15 18-6-6 6-6" /></svg>
          </Link>
          <button type="button" onClick={() => setEditando((v) => !v)} className="min-h-toque px-4 rounded-full bg-black/20 hover:bg-black/30 font-medium">
            {editando ? 'Fechar' : 'Editar'}
          </button>
        </nav>

        <header className="flex flex-col items-center text-center md:flex-row md:items-end md:text-left gap-5 mb-8 [text-shadow:0_1px_10px_rgb(0_0_0/0.35)]">
          <Capa livro={livro} className="w-44 md:w-52 shrink-0" />
          <motion.div className="min-w-0 max-w-full [overflow-wrap:anywhere]" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.12 }}>
            <h1 className="titulo-grande">{livro.titulo}</h1>
            <p className="mt-2 text-lg">{livro.autores.join(', ') || 'Autor desconhecido'}</p>
            <p className="text-sm">{[livro.editora, livro.total_paginas ? `${livro.total_paginas} páginas` : null].filter(Boolean).join(' · ')}</p>
          </motion.div>
        </header>

        {editando ? (
          <section className="vidro rounded-g p-5 mb-6">
            <FormLivro inicial={livro} idAtual={livro.id} rotuloSalvar="Salvar alterações"
              aoSalvar={async (d) => {
                const novo = await salvar(db, 'books', userId, { ...livro, ...d, cor_principal: d.capa_url === livro.capa_url ? livro.cor_principal : null })
                if (novo.capa_url !== livro.capa_url) void atualizarCorDaCapa(userId, novo)
                setEditando(false)
              }}
              aoCancelar={() => setEditando(false)} />
            <button type="button" onClick={apagar} className="mt-6 min-h-toque px-4 rounded-full text-perigo border border-perigo/50">Remover livro</button>
          </section>
        ) : (
          <>
            <div role="group" aria-label="Situação" className="vidro rounded-full p-1 grid grid-cols-3 mb-6">
              {STATUS.map((s) => (
                <button key={s.valor} type="button" aria-pressed={livro.status === s.valor}
                  onClick={() => salvar(db, 'books', userId, {
                    ...livro, status: s.valor,
                    iniciado_em: s.valor !== 'quero_ler' ? livro.iniciado_em ?? dataLocal() : livro.iniciado_em,
                    terminado_em: s.valor === 'lido' ? livro.terminado_em ?? dataLocal() : null,
                  })}
                  className={`min-h-toque rounded-full text-sm font-semibold transition ${livro.status === s.valor ? 'bg-white text-black' : ''}`}>
                  {s.rotulo}
                </button>
              ))}
            </div>

            <section className="vidro rounded-g p-5 mb-6" aria-label="Progresso">
              <div className="flex justify-between items-baseline mb-2">
                <p className="text-3xl font-extrabold tracking-tight">{p.percentual !== null ? `${Math.round(p.percentual)}%` : `pág. ${p.paginaAtual}`}</p>
                <p className="text-sm">{p.total ? `${p.paginaAtual} de ${p.total}` : 'Total de páginas desconhecido'}</p>
              </div>
              {p.percentual !== null && (
                <div className="h-2 rounded-full bg-white/20 overflow-hidden mb-4" role="progressbar" aria-valuenow={Math.round(p.percentual)} aria-valuemin={0} aria-valuemax={100} aria-label="Progresso da leitura">
                  <motion.div className="h-full bg-white rounded-full" initial={{ width: 0 }} animate={{ width: `${p.percentual}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} />
                </div>
              )}
              <dl className="grid grid-cols-3 gap-3 mb-5 text-center">
                <div><dt className="text-xs">Restantes</dt><dd className="text-xl font-bold">{p.restantes ?? '—'}</dd></div>
                <div><dt className="text-xs">Págs./dia</dt><dd className="text-xl font-bold">{p.mediaDiaria ? fmtNum(p.mediaDiaria) : '—'}</dd></div>
                <div><dt className="text-xs">Termina em</dt><dd className="text-xl font-bold">{p.previsao ? fmtData(p.previsao).replace(/ de \d{4}$/, '') : '—'}</dd></div>
              </dl>
              {p.mediaDiaria && <p className="sr-only">Média calculada nos últimos {p.janelaDias} dias.</p>}
              {livro.status !== 'lido' && <RegistroRapido livro={livro} registros={registros} userId={userId} autoFocus={hash === '#progresso'} />}
            </section>

            <section className="mb-8" aria-labelledby="titulo-notas">
              <div className="flex flex-wrap items-center mb-3 gap-2">
                <h2 id="titulo-notas" className="text-2xl font-bold tracking-tight">Notas</h2>
                <Link to={`/livro/${livro.id}/grafo`} className="mr-auto min-h-toque px-3 rounded-full flex items-center text-sm font-semibold underline underline-offset-4">Ver grafo</Link>
                <div className="flex gap-2">
                  <Link to={`/livro/${livro.id}/nota/nova?modo=foto`} className="min-h-toque px-4 rounded-full bg-white text-black font-semibold flex items-center">📷 Foto</Link>
                  <Link to={`/livro/${livro.id}/nota/nova?modo=texto`} className="min-h-toque px-4 rounded-full bg-black/30 border border-white/30 font-semibold flex items-center">Escrever</Link>
                </div>
              </div>
              <NotasDoLivro bookId={livro.id} />
            </section>

            {registros.length > 0 && (
              <section className="mb-10" aria-labelledby="titulo-registros">
                <h2 id="titulo-registros" className="text-lg font-bold mb-2">Registros de leitura</h2>
                <ul className="vidro rounded-m divide-y divide-white/10">
                  {registros.slice(0, 20).map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-3 pl-4 pr-1 py-1">
                      <span className="text-sm">{fmtData(r.data)} · págs. {r.pagina_inicial ?? 0}–{r.pagina_final}</span>
                      <button type="button" aria-label={`Apagar registro de ${fmtData(r.data)}`} onClick={() => excluir(db, 'reading_logs', r.id)}
                        className="min-h-toque min-w-toque rounded-full hover:bg-white/10">✕</button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  )
}
