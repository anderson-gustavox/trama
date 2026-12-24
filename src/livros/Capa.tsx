import { motion } from 'motion/react'
import type { Livro } from '../dados/tipos'

interface Props {
  livro: Pick<Livro, 'id' | 'titulo' | 'capa_url' | 'cor_principal' | 'autores'>
  className?: string
  /** Compartilha o layoutId com a capa da página do livro (transição sem corte). */
  transicao?: boolean
}

export function Capa({ livro, className = '', transicao = true }: Props) {
  return (
    <motion.div
      layoutId={transicao ? `capa-${livro.id}` : undefined}
      transition={{ type: 'spring', stiffness: 380, damping: 36 }}
      className={`aspect-[2/3] rounded-[10px] overflow-hidden shadow-[0_12px_30px_-8px_rgb(0_0_0/0.7)] ring-1 ring-white/10 ${className}`}
      style={{ background: livro.cor_principal ?? '#2a2a38' }}
    >
      {livro.capa_url ? (
        <img src={livro.capa_url} alt={`Capa de ${livro.titulo}`} referrerPolicy="no-referrer" loading="lazy" draggable={false}
          className="size-full object-cover" />
      ) : (
        <div className="size-full p-3 flex flex-col justify-between bg-gradient-to-br from-white/10 to-black/40">
          <p className="font-bold leading-tight text-sm line-clamp-5">{livro.titulo}</p>
          <p className="text-xs opacity-80 line-clamp-2">{livro.autores.join(', ')}</p>
        </div>
      )}
    </motion.div>
  )
}
