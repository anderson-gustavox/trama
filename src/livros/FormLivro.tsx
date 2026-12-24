import { useEffect, useState, type FormEvent } from 'react'
import type { Livro, StatusLivro } from '../dados/tipos'
import { erroIsbn, normalizarIsbn } from './isbn'
import { arquivoParaCapa } from './imagem'
import { acharDuplicado } from './repositorio'
import { Link } from 'react-router'

export type DadosLivro = Pick<Livro,
  'isbn_10' | 'isbn_13' | 'titulo' | 'autores' | 'editora' | 'total_paginas' | 'capa_url' | 'status'>

export const STATUS: Array<{ valor: StatusLivro; rotulo: string }> = [
  { valor: 'lendo', rotulo: 'Lendo' },
  { valor: 'quero_ler', rotulo: 'Quero ler' },
  { valor: 'lido', rotulo: 'Lido' },
]

interface Props {
  inicial: DadosLivro
  idAtual?: string
  rotuloSalvar?: string
  aoSalvar: (d: DadosLivro) => void | Promise<void>
  aoCancelar?: () => void
}

const campo = 'w-full min-h-toque rounded-p bg-black/30 border border-white/15 px-3 py-2 text-texto placeholder:text-texto-suave focus:border-destaque outline-none'

export function FormLivro({ inicial, idAtual, rotuloSalvar = 'Salvar livro', aoSalvar, aoCancelar }: Props) {
  const [d, setD] = useState(inicial)
  const [isbnTexto, setIsbnTexto] = useState(inicial.isbn_13 ?? inicial.isbn_10 ?? '')
  const [autoresTexto, setAutoresTexto] = useState(inicial.autores.join(', '))
  const [duplicado, setDuplicado] = useState<Livro | null>(null)
  const [salvando, setSalvando] = useState(false)
  const erroDoIsbn = erroIsbn(isbnTexto)

  useEffect(() => {
    const isbn = normalizarIsbn(isbnTexto)
    let ativo = true
    acharDuplicado({ isbn_13: isbn?.isbn13 ?? null, isbn_10: isbn?.isbn10 ?? null, titulo: d.titulo }).then((l) => {
      if (ativo) setDuplicado(l && l.id !== idAtual ? l : null)
    })
    return () => { ativo = false }
  }, [isbnTexto, d.titulo, idAtual])

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    if (!d.titulo.trim() || erroDoIsbn) return
    setSalvando(true)
    const isbn = normalizarIsbn(isbnTexto)
    try {
      await aoSalvar({
        ...d,
        titulo: d.titulo.trim(),
        isbn_13: isbn?.isbn13 ?? null,
        isbn_10: isbn?.isbn10 ?? null,
        autores: autoresTexto.split(/[,;]/).map((a) => a.trim()).filter(Boolean),
        editora: d.editora?.trim() || null,
      })
    } finally {
      setSalvando(false)
    }
  }

  const trocarCapa = async (arquivo: File | undefined) => {
    if (!arquivo) return
    setD({ ...d, capa_url: await arquivoParaCapa(arquivo) })
  }

  return (
    <form onSubmit={enviar} className="flex flex-col gap-4">
      <div className="flex gap-4 items-start">
        <label className="shrink-0 w-28 aspect-[2/3] rounded-p overflow-hidden bg-white/5 border border-white/15 flex items-center justify-center text-center text-xs text-texto-suave cursor-pointer">
          {d.capa_url
            ? <img src={d.capa_url} alt="Capa" referrerPolicy="no-referrer" className="size-full object-cover" />
            : <span className="p-2">Adicionar capa</span>}
          <input type="file" accept="image/*" className="sr-only" onChange={(e) => trocarCapa(e.target.files?.[0])} />
        </label>
        <div className="flex-1 flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            Título *
            <input className={campo} value={d.titulo} required onChange={(e) => setD({ ...d, titulo: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Autores <span className="sr-only">(separados por vírgula)</span>
            <input className={campo} value={autoresTexto} placeholder="Separados por vírgula" onChange={(e) => setAutoresTexto(e.target.value)} />
          </label>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-sm col-span-2 sm:col-span-1">
          Editora
          <input className={campo} value={d.editora ?? ''} onChange={(e) => setD({ ...d, editora: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Páginas
          <input className={campo} inputMode="numeric" value={d.total_paginas ?? ''}
            onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, ''), 10); setD({ ...d, total_paginas: n > 0 ? n : null }) }} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          ISBN
          <input className={campo} inputMode="numeric" value={isbnTexto} aria-invalid={Boolean(erroDoIsbn)}
            aria-describedby="erro-isbn" onChange={(e) => setIsbnTexto(e.target.value)} />
        </label>
      </div>
      {erroDoIsbn && <p id="erro-isbn" role="alert" className="text-sm text-perigo -mt-2">{erroDoIsbn}</p>}

      <fieldset className="flex gap-2 flex-wrap">
        <legend className="text-sm mb-1">Situação</legend>
        {STATUS.map((s) => (
          <label key={s.valor} className={`min-h-toque px-4 rounded-full border flex items-center cursor-pointer ${d.status === s.valor ? 'bg-white text-black border-white' : 'border-white/20'}`}>
            <input type="radio" name="status" className="sr-only" checked={d.status === s.valor} onChange={() => setD({ ...d, status: s.valor })} />
            {s.rotulo}
          </label>
        ))}
      </fieldset>

      {duplicado && (
        <p role="status" className="vidro rounded-p p-3 text-sm">
          Este livro já está na sua biblioteca.{' '}
          <Link to={`/livro/${duplicado.id}`} className="underline font-semibold">Abrir “{duplicado.titulo}”</Link>
        </p>
      )}

      <div className="flex gap-3 justify-end">
        {aoCancelar && <button type="button" onClick={aoCancelar} className="min-h-toque px-5 rounded-full text-texto-suave">Cancelar</button>}
        <button type="submit" disabled={salvando || !d.titulo.trim() || Boolean(erroDoIsbn)}
          className="min-h-toque px-6 rounded-full bg-destaque-forte text-white font-semibold disabled:opacity-50">
          {salvando ? 'Salvando…' : rotuloSalvar}
        </button>
      </div>
    </form>
  )
}
