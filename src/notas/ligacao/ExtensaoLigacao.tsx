import Mention from '@tiptap/extension-mention'
import { NodeViewWrapper, ReactNodeViewRenderer, ReactRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router'
import { db } from '../../dados/db'
import { rotuloDoAlvo } from '../../ligacoes/ligacoes'
import { NO_LIGACAO } from '../markdown'
import { MenuLigacao, type MenuLigacaoRef, type PropsMenuLigacao } from './MenuLigacao'

/** Título atual e destino de um token "tipo:id" (atualiza sozinho se algo for renomeado). */
export function useAlvo(token: string | null) {
  return useLiveQuery(async () => {
    if (!token) return null
    const [tipo, id] = token.split(':') as [string, string]
    const rotulo = await rotuloDoAlvo(db, token)
    let href: string | null = null
    if (tipo === 'nota') href = `/nota/${id}`
    else if (tipo === 'livro') href = `/livro/${id}`
    else {
      const c = await db.chapters.get(id)
      if (c) href = `/livro/${c.book_id}#cap-${id}`
    }
    return { rotulo, href }
  }, [token])
}

const classeChip = 'inline-flex items-baseline gap-1 rounded-md px-1.5 py-px mx-px align-baseline bg-[rgb(var(--cor-livro)/0.22)] ring-1 ring-white/20 text-texto font-medium no-underline'

function ChipLigacao({ node, editor, selected }: ReactNodeViewProps) {
  const token = (node.attrs.id as string | null) ?? null
  const alvo = useAlvo(token)
  const texto = alvo === undefined ? (node.attrs.label as string | null) ?? '…' : alvo?.rotulo ?? 'ligação removida'
  const conteudo = <><span aria-hidden className="opacity-70">↗</span>{texto}</>
  return (
    <NodeViewWrapper as="span" className="inline" data-ligacao={token ?? ''}>
      {!editor.isEditable && alvo?.href ? (
        <Link to={alvo.href} className={`${classeChip} hover:bg-white/15 underline-offset-2 hover:underline`}>{conteudo}</Link>
      ) : (
        <span className={`${classeChip} ${selected ? 'ring-2 ring-destaque' : ''} ${alvo === null || alvo?.rotulo == null ? 'line-through opacity-80' : ''}`}
          title={token ?? undefined}>{conteudo}</span>
      )}
    </NodeViewWrapper>
  )
}

/** Nó de ligação `[[tipo:id]]` com o menu de sugestões do `[[`. */
export const ExtensaoLigacao = Mention.extend({
  name: NO_LIGACAO,
  addNodeView() {
    return ReactNodeViewRenderer(ChipLigacao, { as: 'span' })
  },
}).configure({
  renderText: ({ node }) => `[[${node.attrs.id}]]`,
  deleteTriggerWithBackspace: true,
  suggestion: {
    char: '[[',
    allowSpaces: true,
    allowedPrefixes: null,
    items: () => [],
    render: () => {
      let renderer: ReactRenderer<MenuLigacaoRef, PropsMenuLigacao> | null = null
      let desmontar: (() => void) | null = null
      return {
        onStart: (props) => {
          renderer = new ReactRenderer(MenuLigacao, {
            editor: props.editor,
            props: { editor: props.editor, range: props.range, query: props.query, command: props.command },
          })
          desmontar = props.mount?.(renderer.element as HTMLElement) ?? null
        },
        onUpdate: (props) => {
          renderer?.updateProps({ editor: props.editor, range: props.range, query: props.query, command: props.command })
        },
        onKeyDown: ({ event }) => {
          if (event.key === 'Escape') return false // o plugin fecha
          return renderer?.ref?.onKeyDown(event) ?? false
        },
        onExit: () => {
          desmontar?.()
          renderer?.destroy()
          renderer = null
        },
      }
    },
  },
})
