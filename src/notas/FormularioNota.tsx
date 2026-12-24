import { useEffect, useId, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, salvar, salvarFotoLocal } from '../dados/db'
import type { Nota } from '../dados/tipos'
import { useSessao } from '../auth/sessao'
import { recalcularLigacoes } from '../ligacoes/ligacoes'
import { ordenarCapitulos, proximaOrdem } from './agrupar'
import { EditorComentario } from './EditorComentario'
import { comprimirParaWebp } from './imagem'
import { mensagemDeErro } from '../app/erros'
import { NOVO_CAPITULO, SeletorCapitulo, classeCampo, escolhaVazia, type EscolhaCapitulo } from './SeletorCapitulo'

interface Props {
  bookId: string
  /** Nota existente (edição). */
  nota?: Nota
  trechoInicial?: string
  /** Recorte da foto (fluxo da foto): habilita "Guardar a foto". */
  foto?: Blob | null
  /** Conteúdo extra acima do trecho (ex.: confiança do OCR, botão de reprocessar). */
  acimaDoTrecho?: React.ReactNode
  onSalvo: (nota: Nota) => void
  onCancelar?: () => void
}

export function FormularioNota({ bookId, nota, trechoInicial = '', foto, acimaDoTrecho, onSalvo, onCancelar }: Props) {
  const { sessao } = useSessao()
  const userId = sessao!.user.id
  const ids = { trecho: useId(), pagina: useId() }

  const capitulos = useLiveQuery(
    async () => ordenarCapitulos((await db.chapters.where('book_id').equals(bookId).toArray()).filter((c) => !c.deleted_at)),
    [bookId],
  ) ?? []

  const [trecho, setTrecho] = useState(nota?.trecho ?? trechoInicial)
  const [comentario, setComentario] = useState(nota?.comentario ?? '')
  const [pagina, setPagina] = useState(nota?.pagina != null ? String(nota.pagina) : '')
  const [capitulo, setCapitulo] = useState<EscolhaCapitulo>({ ...escolhaVazia, valor: nota?.chapter_id ?? '' })
  const [guardarFoto, setGuardarFoto] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  // O OCR pode terminar depois da montagem (ex.: reprocessar)
  useEffect(() => { if (!nota) setTrecho(trechoInicial) }, [trechoInicial, nota])

  const vazio = !trecho.trim() && !comentario.trim()

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (vazio) { setErro('Escreva o trecho ou o comentário antes de salvar.'); return }
    setErro(null)
    setSalvando(true)
    try {
      let chapterId: string | null = capitulo.valor || null
      if (capitulo.valor === NOVO_CAPITULO) {
        if (!capitulo.numero && !capitulo.titulo.trim()) throw new Error('Informe o número ou o título do novo capítulo.')
        const novo = await salvar(db, 'chapters', userId, {
          book_id: bookId,
          numero: capitulo.numero ? Number(capitulo.numero) : null,
          titulo: capitulo.titulo.trim() || null,
          ordem: capitulo.numero ? Number(capitulo.numero) : proximaOrdem(capitulos),
        })
        chapterId = novo.id
      }
      const noteId = nota?.id ?? crypto.randomUUID()
      let fotoPath = nota?.foto_path ?? null
      if (foto && guardarFoto) {
        fotoPath = `${userId}/${noteId}.webp`
        await salvarFotoLocal(db, fotoPath, await comprimirParaWebp(foto))
      }
      const salva = await salvar(db, 'notes', userId, {
        id: noteId,
        book_id: bookId,
        chapter_id: chapterId,
        pagina: pagina ? Number(pagina) : null,
        trecho: trecho.trim() || null,
        comentario: comentario.trim() || null,
        foto_path: fotoPath,
      })
      await recalcularLigacoes(db, userId, salva)
      onSalvo(salva)
    } catch (err) {
      console.error(err)
      setErro(mensagemDeErro(err, 'Não foi possível salvar a nota. Tente de novo.'))
      setSalvando(false)
    }
  }

  return (
    <form onSubmit={enviar} className="flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        <label htmlFor={ids.trecho} className="text-sm font-medium text-texto-suave">Trecho do livro</label>
        {acimaDoTrecho}
        <textarea id={ids.trecho} value={trecho} onChange={(e) => setTrecho(e.target.value)} rows={6}
          placeholder="Cole ou digite o trecho que você destacou"
          className="trecho-livro w-full min-h-32 md:min-h-40 resize-y text-texto placeholder:text-texto-suave border border-white/10 focus:border-destaque outline-none" />
      </section>

      <section className="flex flex-col gap-2">
        <span className="text-sm font-medium text-texto-suave" id={`${ids.trecho}-c`}>Por que destaquei</span>
        <EditorComentario valor={comentario} onChange={setComentario} rotulo="Por que destaquei"
          placeholder="O que esse trecho te fez pensar?" classeAltura="min-h-32 md:min-h-[40vh]" />
      </section>

      <div className="grid gap-4 md:grid-cols-[1fr_10rem]">
        <SeletorCapitulo capitulos={capitulos} escolha={capitulo} onChange={setCapitulo} />
        <div className="flex flex-col gap-2">
          <label htmlFor={ids.pagina} className="text-sm font-medium text-texto-suave">Página</label>
          <input id={ids.pagina} inputMode="numeric" value={pagina} placeholder="Ex.: 42"
            onChange={(e) => setPagina(e.target.value.replace(/\D/g, ''))} className={classeCampo} />
        </div>
      </div>

      {foto && (
        <label className="flex items-center gap-3 min-h-toque cursor-pointer select-none">
          <input type="checkbox" checked={guardarFoto} onChange={(e) => setGuardarFoto(e.target.checked)} className="size-5 accent-[var(--cor-destaque)]" />
          <span>Guardar a foto do trecho <span className="text-texto-suave text-sm">(opcional, ocupa espaço)</span></span>
        </label>
      )}

      {erro && <p role="alert" className="text-perigo">{erro}</p>}

      <div className="sticky bottom-[calc(var(--barra-inferior-altura)+env(safe-area-inset-bottom)+76px)] md:bottom-4 z-10 flex gap-3 justify-end">
        {onCancelar && (
          <button type="button" onClick={onCancelar} className="vidro min-h-toque px-5 rounded-full font-semibold">Cancelar</button>
        )}
        <button type="submit" disabled={salvando}
          className="min-h-toque px-6 rounded-full bg-destaque-forte text-white font-semibold shadow-lg shadow-black/40 disabled:opacity-60">
          {salvando ? 'Salvando…' : 'Salvar nota'}
        </button>
      </div>
    </form>
  )
}
