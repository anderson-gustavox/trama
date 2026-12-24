/**
 * Conversão simples Tiptap (JSON) ↔ Markdown para o comentário da nota.
 * Suporta: parágrafos, quebra de linha, **negrito**, *itálico*, listas (- e 1.) e citação (>).
 * Ligações (Fase 4): o nó `ligacao` do editor ↔ `[[nota:UUID]]`, `[[capitulo:UUID]]`, `[[livro:UUID]]`.
 * O token guarda só o ID; o título é buscado na hora de exibir (não quebra ao renomear).
 */

export const NO_LIGACAO = 'ligacao'
export type TipoLigacao = 'nota' | 'capitulo' | 'livro'
/** `[[tipo:id]]` — o id aceita UUID ou qualquer [A-Za-z0-9_-]. */
export const RE_LIGACAO = /\[\[(nota|capitulo|livro):([A-Za-z0-9_-]+)\]\]/g

export function tokenLigacao(tipo: TipoLigacao, id: string) {
  return `${tipo}:${id}`
}

export interface Marca { type: string; attrs?: Record<string, unknown> }
export interface NoTiptap {
  type: string
  text?: string
  marks?: Marca[]
  attrs?: Record<string, unknown>
  content?: NoTiptap[]
}

// ---------- Tiptap → Markdown ----------

function escapar(texto: string): string {
  return texto.replace(/([\\*_])/g, '\\$1')
}

function inlineParaMd(nos: NoTiptap[] = []): string {
  let saida = ''
  for (const no of nos) {
    if (no.type === 'hardBreak') { saida += '\\\n'; continue }
    if (no.type === NO_LIGACAO) { if (no.attrs?.id) saida += `[[${no.attrs.id}]]`; continue }
    if (no.type !== 'text' || !no.text) continue
    const tipos = new Set((no.marks ?? []).map((m) => m.type))
    // Espaços nas bordas ficam fora dos marcadores ("** a**" não é negrito em Markdown)
    const [, antes = '', meio = '', depois = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(no.text) ?? []
    let t = escapar(meio)
    if (t) {
      if (tipos.has('italic')) t = `*${t}*`
      if (tipos.has('bold')) t = `**${t}**`
    }
    saida += antes + t + depois
  }
  return saida
}

function blocoParaMd(no: NoTiptap): string {
  switch (no.type) {
    case 'paragraph':
      return inlineParaMd(no.content)
    case 'blockquote':
      return blocosParaMd(no.content).split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n')
    case 'bulletList':
      return (no.content ?? []).map((item) => `- ${itemParaMd(item)}`).join('\n')
    case 'orderedList': {
      const inicio = Number(no.attrs?.start ?? 1)
      return (no.content ?? []).map((item, i) => `${inicio + i}. ${itemParaMd(item)}`).join('\n')
    }
    default:
      return no.content ? blocosParaMd(no.content) : inlineParaMd([no])
  }
}

function itemParaMd(item: NoTiptap): string {
  return blocosParaMd(item.content).split('\n').filter(Boolean).join('\n   ')
}

function blocosParaMd(nos: NoTiptap[] = []): string {
  return nos.map(blocoParaMd).join('\n\n')
}

export function tiptapParaMarkdown(doc: NoTiptap): string {
  return blocosParaMd(doc.content).replace(/\n{3,}/g, '\n\n').trim()
}

// ---------- Markdown → Tiptap ----------

function texto(t: string, marks: string[]): NoTiptap {
  return marks.length ? { type: 'text', text: t, marks: marks.map((type) => ({ type })) } : { type: 'text', text: t }
}

/** Inline: **negrito**, *itálico* / _itálico_, escapes com \ e quebra "\\\n" ou "  \n". */
export function inlineDeMd(md: string): NoTiptap[] {
  const nos: NoTiptap[] = []
  let negrito = false, italico = false, buffer = ''
  const marcas = () => [...(negrito ? ['bold'] : []), ...(italico ? ['italic'] : [])]
  const descarregar = () => { if (buffer) { nos.push(texto(buffer, marcas())); buffer = '' } }
  for (let i = 0; i < md.length; i++) {
    const c = md[i]!
    if (c === '[' && md[i + 1] === '[') {
      const m = /^\[\[(nota|capitulo|livro):([A-Za-z0-9_-]+)\]\]/.exec(md.slice(i))
      if (m) { descarregar(); nos.push({ type: NO_LIGACAO, attrs: { id: `${m[1]}:${m[2]}` } }); i += m[0].length - 1; continue }
    }
    if (c === '\\' && md[i + 1] === '\n') { descarregar(); nos.push({ type: 'hardBreak' }); i++; continue }
    if (c === '\\' && i + 1 < md.length) { buffer += md[++i]; continue }
    if (c === '\n') {
      if (/ {2,}$/.test(buffer)) { buffer = buffer.replace(/ +$/, ''); descarregar(); nos.push({ type: 'hardBreak' }) }
      else buffer += ' '
      continue
    }
    if ((c === '*' || c === '_') && md[i + 1] === c) {
      // só abre se houver fechamento adiante
      if (negrito || md.indexOf(c + c, i + 2) > -1) { descarregar(); negrito = !negrito; i++; continue }
    }
    if (c === '*' || c === '_') {
      const fechaAdiante = md.slice(i + 1).replace(/\\./g, '').includes(c)
      if (italico || fechaAdiante) { descarregar(); italico = !italico; continue }
    }
    buffer += c
  }
  descarregar()
  return nos
}

function paragrafo(md: string): NoTiptap {
  const content = inlineDeMd(md)
  return content.length ? { type: 'paragraph', content } : { type: 'paragraph' }
}

function blocosDeMd(md: string): NoTiptap[] {
  const linhas = md.replace(/\r\n?/g, '\n').split('\n')
  const blocos: NoTiptap[] = []
  let i = 0
  while (i < linhas.length) {
    const linha = linhas[i]!
    if (!linha.trim()) { i++; continue }

    if (/^\s*>/.test(linha)) {
      const corpo: string[] = []
      while (i < linhas.length && /^\s*>/.test(linhas[i]!)) corpo.push(linhas[i++]!.replace(/^\s*> ?/, ''))
      blocos.push({ type: 'blockquote', content: blocosDeMd(corpo.join('\n')) })
      continue
    }

    const lista = /^\s*([-*+]|\d+[.)])\s+/.exec(linha)
    if (lista) {
      const ordenada = /\d/.test(lista[1]!)
      const reItem = ordenada ? /^\s*\d+[.)]\s+/ : /^\s*[-*+]\s+/
      const itens: string[] = []
      while (i < linhas.length && linhas[i]!.trim()) {
        const l = linhas[i]!
        if (reItem.test(l)) itens.push(l.replace(reItem, ''))
        else if (itens.length) itens[itens.length - 1] += '\n' + l.trim()
        i++
      }
      const content = itens.map((t) => ({ type: 'listItem', content: [paragrafo(t)] }))
      const inicio = ordenada ? Number(/\d+/.exec(lista[1]!)![0]) : 1
      blocos.push(ordenada
        ? { type: 'orderedList', ...(inicio !== 1 ? { attrs: { start: inicio } } : {}), content }
        : { type: 'bulletList', content })
      continue
    }

    const corpo: string[] = []
    while (i < linhas.length && linhas[i]!.trim() && !/^\s*(>|[-*+]\s|\d+[.)]\s)/.test(linhas[i]!)) corpo.push(linhas[i++]!)
    blocos.push(paragrafo(corpo.join('\n')))
  }
  return blocos
}

export function markdownParaTiptap(md: string | null | undefined): NoTiptap {
  const content = blocosDeMd(md ?? '')
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] }
}

/** Texto puro (para prévias e busca). `rotulo` troca cada token `[[tipo:id]]` por um título. */
export function markdownParaTextoPuro(
  md: string | null | undefined,
  rotulo: (token: string) => string = (token) => `[[${token}]]`,
): string {
  return (md ?? '')
    .replace(RE_LIGACAO, (_, tipo: string, id: string) => rotulo(`${tipo}:${id}`))
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*([-*+]|\d+[.)])\s+/gm, '')
    .replace(/\\\n/g, '\n')
    .replace(/(\*\*|__|\*|_)(.+?)\1/g, '$2')
    .replace(/\\([\\*_])/g, '$1')
    .trim()
}
