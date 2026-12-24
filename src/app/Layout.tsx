import { useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { MenuAdicionar } from './MenuAdicionar'
import { useSair } from './useSair'
import { IndicadorSync, useEstadoSync } from '../sync'
import { useSessao } from '../auth/sessao'
import { AnuncioDeRota } from './titulo'

function IconeBiblioteca() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <rect x="3" y="4" width="5" height="16" rx="1" /><rect x="10" y="4" width="5" height="16" rx="1" /><path d="m17 5 4 14" />
    </svg>
  )
}
function IconeGrafo() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="6" cy="6" r="2.5" /><circle cx="18" cy="8" r="2.5" /><circle cx="10" cy="18" r="2.5" />
      <path d="M8.2 7 15.6 7.7M7 8.3l2.2 7.3M16.4 10.1l-4.6 6.1" />
    </svg>
  )
}
function IconeConta() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
    </svg>
  )
}
function IconeMais() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

const classeLink = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-3 min-h-toque min-w-toque justify-center rounded-full px-4 transition-colors ${
    isActive ? 'text-texto bg-white/10' : 'text-texto-suave hover:text-texto'
  }`

export function Layout() {
  const { sessao } = useSessao()
  const sair = useSair()
  const [menuAberto, setMenuAberto] = useState(false)
  const adicionar = () => setMenuAberto(true)

  return (
    <div className="fundo-ambiente min-h-full md:grid md:grid-cols-[240px_1fr]">
      {/* PC: navegação lateral */}
      <aside className="hidden md:flex flex-col gap-2 p-4 sticky top-0 h-dvh">
        <div className="flex items-center gap-3 px-2 py-4">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="size-9 rounded-p" />
          <span className="text-xl font-bold tracking-tight">Trama</span>
        </div>
        <nav className="flex flex-col gap-1" aria-label="Principal">
          <NavLink to="/" end className={(s) => `${classeLink(s)} justify-start!`}><IconeBiblioteca /> Biblioteca</NavLink>
          <NavLink to="/grafo" className={(s) => `${classeLink(s)} justify-start!`}><IconeGrafo /> Grafo</NavLink>
          <NavLink to="/conta" className={(s) => `${classeLink(s)} justify-start!`}><IconeConta /> Conta e exportação</NavLink>
        </nav>
        <button type="button" onClick={adicionar}
          className="mt-2 min-h-toque rounded-full bg-destaque-forte text-white font-semibold flex items-center justify-center gap-2">
          <IconeMais /> Adicionar
        </button>
        <div className="mt-auto text-sm text-texto-suave px-2">
          <div className="mb-2"><IndicadorSync /></div>
          <p className="truncate">{sessao?.user.email}</p>
          <button type="button" onClick={sair} className="min-h-toque min-w-toque -ml-2 px-2 rounded-full hover:text-texto hover:bg-white/5">Sair</button>
        </div>
      </aside>

      <main className="min-h-dvh pb-[calc(var(--barra-inferior-altura)+env(safe-area-inset-bottom)+72px)] md:pb-8">
        <Outlet />
      </main>
      <AnuncioDeRota />

      {/* Celular: barra inferior flutuante */}
      <nav aria-label="Principal"
        className="md:hidden vidro fixed inset-x-4 bottom-[calc(12px+env(safe-area-inset-bottom))] h-(--barra-inferior-altura) rounded-full flex items-center justify-around px-3 z-50">
        <NavLink to="/" end className={classeLink} aria-label="Biblioteca"><IconeBiblioteca /></NavLink>
        <button type="button" onClick={adicionar} aria-label="Adicionar livro, progresso ou nota"
          className="size-14 rounded-full bg-destaque-forte text-white flex items-center justify-center shadow-lg shadow-destaque-forte/40 active:scale-95 transition">
          <IconeMais />
        </button>
        <NavLink to="/grafo" className={classeLink} aria-label="Grafo"><IconeGrafo /></NavLink>
      </nav>
      <SyncFlutuante />
      <MenuAdicionar aberto={menuAberto} aoFechar={() => setMenuAberto(false)} />
    </div>
  )
}

/** Celular: estado da sincronização acima da barra inferior, fora da biblioteca (que já mostra no topo). */
function SyncFlutuante() {
  const { estado } = useEstadoSync()
  const { pathname } = useLocation()
  if (estado === 'sincronizado' || pathname === '/') return null
  return (
    <div className="md:hidden fixed inset-x-0 bottom-[calc(var(--barra-inferior-altura)+env(safe-area-inset-bottom)+20px)] flex justify-center z-40 pointer-events-none">
      <div className="vidro rounded-full px-2 pointer-events-auto"><IndicadorSync /></div>
    </div>
  )
}
