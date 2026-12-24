import { useId } from 'react'
import type { Capitulo } from '../dados/tipos'
import { nomeDoCapitulo } from './agrupar'

export const NOVO_CAPITULO = '__novo'

export interface EscolhaCapitulo {
  /** '' = sem capítulo, NOVO_CAPITULO = criar, ou o id de um capítulo existente */
  valor: string
  numero: string
  titulo: string
}

export const escolhaVazia: EscolhaCapitulo = { valor: '', numero: '', titulo: '' }

const campo = 'w-full min-h-toque rounded-p bg-black/30 border border-white/15 px-3 text-texto placeholder:text-texto-suave focus:border-destaque outline-none'

export function SeletorCapitulo({ capitulos, escolha, onChange }: {
  capitulos: Capitulo[]
  escolha: EscolhaCapitulo
  onChange: (e: EscolhaCapitulo) => void
}) {
  const id = useId()
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium text-texto-suave">Capítulo</label>
      <select id={id} value={escolha.valor} onChange={(e) => onChange({ ...escolha, valor: e.target.value })} className={campo}>
        <option value="">Sem capítulo</option>
        {capitulos.map((c) => <option key={c.id} value={c.id}>{nomeDoCapitulo(c)}</option>)}
        <option value={NOVO_CAPITULO}>＋ Novo capítulo…</option>
      </select>
      {escolha.valor === NOVO_CAPITULO && (
        <div className="grid grid-cols-[6rem_1fr] gap-2">
          <input aria-label="Número do capítulo" inputMode="numeric" placeholder="Nº" value={escolha.numero}
            onChange={(e) => onChange({ ...escolha, numero: e.target.value.replace(/\D/g, '') })} className={campo} />
          <input aria-label="Título do capítulo" placeholder="Título (opcional)" value={escolha.titulo}
            onChange={(e) => onChange({ ...escolha, titulo: e.target.value })} className={campo} />
        </div>
      )}
    </div>
  )
}

export { campo as classeCampo }
