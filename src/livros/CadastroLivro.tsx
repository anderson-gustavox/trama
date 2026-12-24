import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { db, salvar } from '../dados/db'
import { useUserId } from '../auth/useUsuario'
import { dataLocal } from '../progresso/calculo'
import { buscarPorIsbn, buscarPorTexto, type ResultadoLivro } from './busca/fontes'
import { FormLivro, type DadosLivro } from './FormLivro'
import { erroIsbn, normalizarIsbn } from './isbn'
import { atualizarCorDaCapa } from './repositorio'
import { Cabecalho } from '../app/Cabecalho'
import { estaOffline, MENSAGENS, mensagemDeErro } from '../app/erros'

const LeitorCodigo = lazy(() => import('./LeitorCodigo').then((m) => ({ default: m.LeitorCodigo })))

type Aba = 'camera' | 'isbn' | 'busca' | 'manual'
const ABAS: Array<{ id: Aba; rotulo: string }> = [
  { id: 'camera', rotulo: 'Câmera' },
  { id: 'isbn', rotulo: 'ISBN' },
  { id: 'busca', rotulo: 'Buscar' },
  { id: 'manual', rotulo: 'Manual' },
]

const VAZIO: DadosLivro = {
  isbn_10: null, isbn_13: null, titulo: '', autores: [], editora: null, total_paginas: null, capa_url: null, status: 'lendo',
}

function paraDados(r: ResultadoLivro): DadosLivro {
  return {
    isbn_10: r.isbn10, isbn_13: r.isbn13, titulo: r.titulo, autores: r.autores,
    editora: r.editora, total_paginas: r.paginas, capa_url: r.capaUrl, status: 'lendo',
  }
}

const campo = 'w-full min-h-toque rounded-full bg-black/30 border border-white/15 px-4 py-2 text-texto placeholder:text-texto-suave focus:border-destaque outline-none'

export function CadastroLivro() {
  const userId = useUserId()
  const navegar = useNavigate()
  const [aba, setAba] = useState<Aba>('camera')
  const [escolhido, setEscolhido] = useState<DadosLivro | null>(null)
  const [mensagem, setMensagem] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(false)

  const consultarIsbn = async (isbn: string) => {
    setMensagem(null)
    setCarregando(true)
    const r = await buscarPorIsbn(isbn)
    setCarregando(false)
    if (r) setEscolhido(paraDados(r))
    else {
      const n = normalizarIsbn(isbn)
      setMensagem(estaOffline() ? MENSAGENS.semInternetBusca : 'Não encontramos esse livro. Preencha os dados à mão.')
      setEscolhido({ ...VAZIO, isbn_13: n?.isbn13 ?? null, isbn_10: n?.isbn10 ?? null })
    }
  }

  const gravar = async (d: DadosLivro) => {
    const hoje = dataLocal()
    setMensagem(null)
    let livro
    try {
      livro = await salvar(db, 'books', userId, {
      ...d,
      cor_principal: null,
      iniciado_em: d.status === 'lendo' || d.status === 'lido' ? hoje : null,
      terminado_em: d.status === 'lido' ? hoje : null,
      })
    } catch (e) {
      console.error(e)
      setMensagem(mensagemDeErro(e, 'Não foi possível salvar o livro. Tente de novo.'))
      return
    }
    void atualizarCorDaCapa(userId, livro)
    navegar(`/livro/${livro.id}`, { replace: true })
  }

  return (
    <div className="px-5 pt-[calc(env(safe-area-inset-top)+16px)] md:px-10 md:pt-10 max-w-2xl">
      <Cabecalho titulo="Novo livro" voltar="/" />

      {escolhido ? (
        <section className="vidro rounded-g p-5">
          {mensagem && <p role="status" className="mb-4 text-sm">{mensagem}</p>}
          <FormLivro inicial={escolhido} aoSalvar={gravar} aoCancelar={() => { setEscolhido(null); setMensagem(null) }} />
        </section>
      ) : (
        <>
          <div role="tablist" aria-label="Forma de cadastro" className="vidro rounded-full p-1 grid grid-cols-4 mb-5">
            {ABAS.map((a) => (
              <button key={a.id} role="tab" type="button" aria-selected={aba === a.id}
                onClick={() => { setAba(a.id); setMensagem(null) }}
                className={`min-h-toque rounded-full text-sm font-medium transition ${aba === a.id ? 'bg-white text-black' : 'text-texto-suave'}`}>
                {a.rotulo}
              </button>
            ))}
          </div>

          {carregando && <p role="status" className="mb-4 text-texto-suave">Buscando o livro…</p>}
          {mensagem && <p role="status" className="mb-4">{mensagem}</p>}

          {aba === 'camera' && !carregando && (
            <Suspense fallback={<p className="text-texto-suave">Abrindo a câmera…</p>}>
              <LeitorCodigo aoLer={consultarIsbn} />
            </Suspense>
          )}
          {aba === 'isbn' && <BuscaIsbn aoBuscar={consultarIsbn} />}
          {aba === 'busca' && <BuscaTexto aoEscolher={(r) => setEscolhido(paraDados(r))} aoManual={() => setAba('manual')} />}
          {aba === 'manual' && <section className="vidro rounded-g p-5"><FormLivro inicial={VAZIO} aoSalvar={gravar} /></section>}
        </>
      )}
    </div>
  )
}

function BuscaIsbn({ aoBuscar }: { aoBuscar: (isbn: string) => void }) {
  const [texto, setTexto] = useState('')
  const erro = erroIsbn(texto)
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (!erro && texto) aoBuscar(texto) }}>
      <label htmlFor="isbn" className="text-sm">ISBN (10 ou 13 dígitos)</label>
      <div className="flex gap-2">
        <input id="isbn" className={campo} inputMode="numeric" autoFocus value={texto} placeholder="978…"
          aria-invalid={Boolean(erro)} onChange={(e) => setTexto(e.target.value)} />
        <button type="submit" disabled={!texto || Boolean(erro)} className="min-h-toque px-5 rounded-full bg-destaque-forte text-white font-semibold disabled:opacity-50">Buscar</button>
      </div>
      {erro && <p role="alert" className="text-sm text-perigo">{erro}</p>}
    </form>
  )
}

function BuscaTexto({ aoEscolher, aoManual }: { aoEscolher: (r: ResultadoLivro) => void; aoManual: () => void }) {
  const [offline, setOffline] = useState(false)
  const [texto, setTexto] = useState('')
  const [resultados, setResultados] = useState<ResultadoLivro[] | null>(null)
  const [buscando, setBuscando] = useState(false)
  const controle = useRef<AbortController | null>(null)

  useEffect(() => {
    if (texto.trim().length < 3) { setResultados(null); return }
    const t = setTimeout(async () => {
      controle.current?.abort()
      const c = new AbortController()
      controle.current = c
      setBuscando(true)
      const r = await buscarPorTexto(texto, c.signal)
      if (!c.signal.aborted) { setResultados(r); setOffline(estaOffline()); setBuscando(false) }
    }, 400)
    return () => clearTimeout(t)
  }, [texto])

  return (
    <div className="flex flex-col gap-4">
      <label htmlFor="busca" className="sr-only">Título ou autor</label>
      <input id="busca" className={campo} type="search" autoFocus value={texto} placeholder="Título ou autor"
        onChange={(e) => setTexto(e.target.value)} />
      {buscando && <p role="status" className="text-texto-suave">Buscando…</p>}
      {resultados && !buscando && resultados.length === 0 && (
        <div className="vidro rounded-m p-4 flex flex-col gap-3 items-start">
          <p>{offline ? MENSAGENS.semInternetBusca : 'Nada encontrado. Confira a grafia, tente só o sobrenome do autor ou cadastre à mão.'}</p>
          <button type="button" onClick={aoManual}
            className="min-h-toque px-5 rounded-full bg-destaque-forte text-white font-semibold">Cadastrar à mão</button>
        </div>
      )}
      <ul className="flex flex-col gap-2">
        {resultados?.map((r, i) => (
          <li key={(r.isbn13 ?? r.titulo) + i}>
            <button type="button" onClick={() => aoEscolher(r)}
              className="vidro w-full rounded-m p-3 flex gap-3 text-left items-center active:scale-[0.99] transition">
              <div className="w-12 aspect-[2/3] shrink-0 rounded-[6px] overflow-hidden bg-white/10">
                {r.capaUrl && <img src={r.capaUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-full object-cover" />}
              </div>
              <div className="min-w-0">
                <p className="font-semibold leading-tight line-clamp-2">{r.titulo}</p>
                <p className="text-sm text-texto-suave truncate">{r.autores.join(', ') || 'Autor desconhecido'}</p>
                <p className="text-xs text-texto-suave">
                  {[r.editora, r.ano, r.paginas ? `${r.paginas} págs.` : null].filter(Boolean).join(' · ')}
                </p>
              </div>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
