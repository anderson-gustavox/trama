import { useEffect, useRef } from 'react'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import { markdownParaTiptap, tiptapParaMarkdown, type NoTiptap } from './markdown'
import { ExtensaoLigacao } from './ligacao/ExtensaoLigacao'
import './notas.css'

interface Props {
  /** Markdown inicial. Mudanças externas depois da montagem são aplicadas se diferirem do conteúdo atual. */
  valor: string
  onChange?: (markdown: string) => void
  placeholder?: string
  editavel?: boolean
  /** Altura mínima do texto (ex.: maior no PC para textos longos). */
  classeAltura?: string
  rotulo?: string
}

// Só o que o Markdown simples suporta, mais as ligações [[tipo:id]].
const extensoesBase = () => [
  StarterKit.configure({
    heading: false, codeBlock: false, code: false, horizontalRule: false,
    strike: false, link: false, underline: false,
  }),
  ExtensaoLigacao,
]

export function EditorComentario({ valor, onChange, placeholder = 'Escreva…', editavel = true, classeAltura = 'min-h-32', rotulo }: Props) {
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const ultimoMd = useRef(valor)

  const editor = useEditor({
    extensions: [...extensoesBase(), Placeholder.configure({ placeholder })],
    content: markdownParaTiptap(valor) as never,
    editable: editavel,
    editorProps: {
      attributes: {
        class: `conteudo-nota ${editavel ? classeAltura : ''}`,
        ...(rotulo && editavel ? { 'aria-label': rotulo } : {}),
        // Somente leitura: é só conteúdo, não um campo (o ProseMirror põe role=textbox por padrão)
        ...(editavel ? { 'aria-multiline': 'true', role: 'textbox' } : { role: 'presentation' }),
      },
    },
    onUpdate: ({ editor: e }) => {
      const md = tiptapParaMarkdown(e.getJSON() as NoTiptap)
      ultimoMd.current = md
      onChangeRef.current?.(md)
    },
  })

  useEffect(() => {
    if (editor && valor !== ultimoMd.current) {
      ultimoMd.current = valor
      editor.commands.setContent(markdownParaTiptap(valor) as never, { emitUpdate: false })
    }
  }, [editor, valor])

  useEffect(() => { editor?.setEditable(editavel) }, [editor, editavel])

  const ativo = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      negrito: e?.isActive('bold') ?? false,
      italico: e?.isActive('italic') ?? false,
      lista: e?.isActive('bulletList') ?? false,
      numerada: e?.isActive('orderedList') ?? false,
      citacao: e?.isActive('blockquote') ?? false,
    }),
  })

  if (!editavel) return <EditorContent editor={editor} />

  const botoes = [
    { rotulo: 'Negrito', curto: 'B', classe: 'font-bold', ativo: ativo?.negrito, acao: () => editor?.chain().focus().toggleBold().run() },
    { rotulo: 'Itálico', curto: 'I', classe: 'italic', ativo: ativo?.italico, acao: () => editor?.chain().focus().toggleItalic().run() },
    { rotulo: 'Lista', curto: '•', classe: '', ativo: ativo?.lista, acao: () => editor?.chain().focus().toggleBulletList().run() },
    { rotulo: 'Lista numerada', curto: '1.', classe: '', ativo: ativo?.numerada, acao: () => editor?.chain().focus().toggleOrderedList().run() },
    { rotulo: 'Citação', curto: '❝', classe: '', ativo: ativo?.citacao, acao: () => editor?.chain().focus().toggleBlockquote().run() },
  ]

  return (
    <div className="rounded-p border border-white/12 bg-black/20 focus-within:border-destaque transition-colors">
      <div role="toolbar" aria-label="Formatação" className="flex gap-1 border-b border-white/10 p-1">
        {botoes.map((b) => (
          <button key={b.rotulo} type="button" onClick={b.acao} aria-pressed={!!b.ativo} title={b.rotulo}
            className={`min-h-toque min-w-toque rounded-p text-texto ${b.classe} ${b.ativo ? 'bg-white/15' : 'hover:bg-white/8'}`}>
            <span aria-hidden>{b.curto}</span><span className="sr-only">{b.rotulo}</span>
          </button>
        ))}
      </div>
      <div className="px-4 py-3 cursor-text" onClick={() => editor?.commands.focus()}>
        <EditorContent editor={editor} />
      </div>
      <p className="px-4 pb-2 text-xs text-texto-suave">Digite <kbd className="font-mono text-texto">[[</kbd> para ligar a um livro, capítulo ou nota.</p>
    </div>
  )
}
