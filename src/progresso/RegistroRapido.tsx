import { useState, type FormEvent } from 'react'
import { db, salvar } from '../dados/db'
import type { Livro, RegistroLeitura } from '../dados/tipos'
import { mensagemDeErro } from '../app/erros'
import { dataLocal, paginaAtual } from './calculo'

interface Props {
  livro: Livro
  registros: RegistroLeitura[]
  userId: string
  autoFocus?: boolean
}

/** "Parei na página X". */
export function RegistroRapido({ livro, registros, userId, autoFocus }: Props) {
  const [pagina, setPagina] = useState('')
  const [data, setData] = useState(dataLocal())
  const [erro, setErro] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)
  const atual = paginaAtual(registros)

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    setErro(null); setOk(null)
    const n = parseInt(pagina, 10)
    if (!n || n < 1) return setErro('Informe a página.')
    if (livro.total_paginas && n > livro.total_paginas) return setErro(`O livro tem ${livro.total_paginas} páginas.`)
    if (n <= atual) return setErro(`Você já registrou a página ${atual}. Para corrigir, apague um registro abaixo.`)

    try {
      await salvar(db, 'reading_logs', userId, { book_id: livro.id, data, pagina_inicial: atual, pagina_final: n })
      if (livro.status === 'quero_ler') {
        await salvar(db, 'books', userId, { ...livro, status: 'lendo', iniciado_em: livro.iniciado_em ?? data })
      }
    } catch (e) {
      console.error(e)
      return setErro(mensagemDeErro(e, 'Não foi possível registrar a página. Tente de novo.'))
    }
    setPagina('')
    setOk(`Página ${n} registrada.`)
  }

  const terminou = livro.total_paginas !== null && atual >= livro.total_paginas && livro.status !== 'lido'

  return (
    <form onSubmit={enviar} className="flex flex-col gap-2" id="progresso">
      <label htmlFor="pagina" className="text-sm font-medium">Parei na página</label>
      <div className="flex gap-2">
        <input id="pagina" inputMode="numeric" autoFocus={autoFocus} value={pagina} placeholder={String(atual + 1)}
          onChange={(e) => setPagina(e.target.value.replace(/\D/g, ''))}
          className="flex-1 min-w-0 min-h-toque rounded-full bg-black/35 border border-white/20 px-4 text-lg font-semibold outline-none focus:border-white" />
        <input type="date" aria-label="Data da leitura" value={data} max={dataLocal()} onChange={(e) => setData(e.target.value)}
          className="w-36 min-h-toque rounded-full bg-black/35 border border-white/20 px-3 text-sm outline-none focus:border-white [color-scheme:dark]" />
        <button type="submit" className="min-h-toque px-5 rounded-full bg-white text-black font-semibold">Salvar</button>
      </div>
      {erro && <p role="alert" className="text-sm font-medium">⚠ {erro}</p>}
      {ok && <p role="status" className="text-sm">{ok}</p>}
      {terminou && (
        <button type="button" onClick={() => salvar(db, 'books', userId, { ...livro, status: 'lido', terminado_em: dataLocal() })}
          className="self-start min-h-toque px-5 rounded-full bg-white/15 border border-white/30 font-semibold">
          🎉 Marcar como lido
        </button>
      )}
    </form>
  )
}
