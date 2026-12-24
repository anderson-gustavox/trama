import { forwardRef, useEffect, useImperativeHandle, useId, useState } from 'react'
import type { Editor, Range } from '@tiptap/core'
import { db } from '../../dados/db'
import { buscarAlvos, type AlvoBusca } from '../../ligacoes/ligacoes'

export interface PropsMenuLigacao {
  editor: Editor
  range: Range
  query: string
  /** Insere o nó de ligação (Mention.command). */
  command: (attrs: { id: string; label: string }) => void
}

export interface MenuLigacaoRef {
  onKeyDown: (e: KeyboardEvent) => boolean
}

const ICONES: Record<AlvoBusca['tipo'], string> = { livro: '📚', capitulo: '§', nota: '❝' }

/**
 * Menu do `[[`: 1º passo lista livros; escolhido o livro, lista "Livro inteiro",
 * capítulos e notas dele. Teclado: ↑ ↓ Enter, Esc fecha, Backspace com busca vazia volta aos livros.
 */
export const MenuLigacao = forwardRef<MenuLigacaoRef, PropsMenuLigacao>(function MenuLigacao(
  { editor, range, query, command }, ref,
) {
  const [livro, setLivro] = useState<AlvoBusca | null>(null)
  const [itens, setItens] = useState<AlvoBusca[] | null>(null)
  const [indice, setIndice] = useState(0)
  const idLista = useId()

  useEffect(() => {
    let ativo = true
    buscarAlvos(db, query, livro?.id).then((r) => { if (ativo) { setItens(r); setIndice(0) } })
    return () => { ativo = false }
  }, [query, livro])

  const escolher = (alvo: AlvoBusca | undefined) => {
    if (!alvo) return
    if (!livro && alvo.tipo === 'livro') {
      // 2º passo: limpa o que foi digitado depois do [[ para filtrar dentro do livro
      setLivro(alvo)
      if (range.to > range.from + 2) editor.chain().focus().deleteRange({ from: range.from + 2, to: range.to }).run()
      else editor.commands.focus()
      return
    }
    command({ id: alvo.token.replace(/^\[\[|\]\]$/g, ''), label: alvo.rotulo })
  }

  const voltar = () => { setLivro(null); editor.commands.focus() }

  useImperativeHandle(ref, () => ({
    onKeyDown: (e) => {
      const n = itens?.length ?? 0
      if (e.key === 'ArrowDown') { setIndice((i) => (n ? (i + 1) % n : 0)); return true }
      if (e.key === 'ArrowUp') { setIndice((i) => (n ? (i - 1 + n) % n : 0)); return true }
      if (e.key === 'Enter' || e.key === 'Tab') { if (!n) return false; escolher(itens![indice]); return true }
      if (e.key === 'Backspace' && livro && !query) { voltar(); return true }
      return false
    },
  }))

  const idOpcao = (i: number) => `${idLista}-${i}`

  return (
    <div className="vidro rounded-m p-1.5 w-[min(22rem,calc(100vw-2rem))] max-h-[min(20rem,50dvh)] overflow-y-auto text-texto shadow-2xl"
      onMouseDown={(e) => e.preventDefault() /* não tira o foco do editor */}>
      <div className="flex items-center gap-1 px-2 pt-1 pb-1.5 text-sm">
        {livro ? (
          <button type="button" onClick={voltar} className="min-h-toque min-w-toque -ml-1 px-2 rounded-full hover:bg-white/10 flex items-center gap-1"
            aria-label="Voltar para os livros">
            <span aria-hidden>‹</span> <span className="truncate max-w-[14rem] font-semibold">{livro.rotulo}</span>
          </button>
        ) : (
          <span className="font-semibold py-2">Ligar a um livro</span>
        )}
      </div>
      <ul role="listbox" id={idLista} aria-label={livro ? `Ligar a algo de ${livro.rotulo}` : 'Escolha o livro'}
        aria-activedescendant={itens?.length ? idOpcao(indice) : undefined}>
        {itens?.map((a, i) => (
          <li key={`${a.tipo}:${a.id}`} id={idOpcao(i)} role="option" aria-selected={i === indice}>
            <button type="button" tabIndex={-1} onClick={() => escolher(a)} onMouseEnter={() => setIndice(i)}
              className={`w-full min-h-toque rounded-p px-3 py-2 flex items-start gap-3 text-left ${i === indice ? 'bg-white/15' : ''}`}>
              <span aria-hidden className="w-5 shrink-0 text-center">{ICONES[a.tipo]}</span>
              <span className="min-w-0">
                <span className="block font-medium leading-snug line-clamp-2">{a.rotulo}</span>
                {a.detalhe && <span className="block text-sm text-texto-suave truncate">{a.detalhe}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {itens && !itens.length && (
        <p className="px-3 py-3 text-sm text-texto-suave">{livro ? 'Nada encontrado neste livro.' : 'Nenhum livro encontrado.'}</p>
      )}
      <p className="sr-only" aria-live="polite">{itens ? `${itens.length} sugestões` : ''}</p>
    </div>
  )
})
