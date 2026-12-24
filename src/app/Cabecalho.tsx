import { Link } from 'react-router'
import type { ReactNode } from 'react'

export function Cabecalho({ titulo, voltar, acoes }: { titulo: string; voltar?: string; acoes?: ReactNode }) {
  return (
    <header className="flex items-center gap-2 mb-6">
      {voltar && (
        <Link to={voltar} aria-label="Voltar" className="min-h-toque min-w-toque -ml-3 flex items-center justify-center rounded-full hover:bg-white/10">
          <svg aria-hidden viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="m15 18-6-6 6-6" /></svg>
        </Link>
      )}
      <h1 className="text-2xl md:text-3xl font-bold tracking-tight flex-1 truncate">{titulo}</h1>
      {acoes}
    </header>
  )
}
