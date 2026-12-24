import { describe, expect, it } from 'vitest'
import { markdownParaTextoPuro, markdownParaTiptap, tiptapParaMarkdown, type NoTiptap } from './markdown'

const p = (...content: NoTiptap[]): NoTiptap => ({ type: 'paragraph', content })
const t = (text: string, ...marks: string[]): NoTiptap =>
  marks.length ? { type: 'text', text, marks: marks.map((type) => ({ type })) } : { type: 'text', text }
const doc = (...content: NoTiptap[]): NoTiptap => ({ type: 'doc', content })

describe('tiptapParaMarkdown', () => {
  it('parágrafos, negrito e itálico', () => {
    const d = doc(p(t('Gostei '), t('muito', 'bold'), t(' disso, '), t('de verdade', 'italic'), t('.')), p(t('Segundo.')))
    expect(tiptapParaMarkdown(d)).toBe('Gostei **muito** disso, *de verdade*.\n\nSegundo.')
  })
  it('negrito e itálico juntos e espaços fora dos marcadores', () => {
    expect(tiptapParaMarkdown(doc(p(t('a'), t(' forte ', 'bold', 'italic'), t('b'))))).toBe('a ***forte*** b')
  })
  it('listas e citação', () => {
    const d = doc(
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('um'))] }, { type: 'listItem', content: [p(t('dois'))] }] },
      { type: 'orderedList', content: [{ type: 'listItem', content: [p(t('primeiro'))] }] },
      { type: 'blockquote', content: [p(t('citação')), p(t('outra'))] },
    )
    expect(tiptapParaMarkdown(d)).toBe('- um\n- dois\n\n1. primeiro\n\n> citação\n>\n> outra')
  })
  it('escapa asteriscos e mantém ligações [[...]]', () => {
    expect(tiptapParaMarkdown(doc(p(t('5 * 3 ver [[nota:abc-123]]'))))).toBe('5 \\* 3 ver [[nota:abc-123]]')
  })
  it('quebra de linha', () => {
    expect(tiptapParaMarkdown(doc(p(t('a'), { type: 'hardBreak' }, t('b'))))).toBe('a\\\nb')
  })
})

describe('markdownParaTiptap', () => {
  it('vazio vira um parágrafo vazio', () => {
    expect(markdownParaTiptap('')).toEqual(doc({ type: 'paragraph' }))
    expect(markdownParaTiptap(null)).toEqual(doc({ type: 'paragraph' }))
  })
  it('inline com marcas', () => {
    expect(markdownParaTiptap('Gostei **muito** e *bem*')).toEqual(
      doc(p(t('Gostei '), t('muito', 'bold'), t(' e '), t('bem', 'italic'))),
    )
  })
  it('asterisco solto não vira itálico', () => {
    expect(markdownParaTiptap('5 * 3')).toEqual(doc(p(t('5 * 3'))))
  })
  it('linhas do mesmo parágrafo são unidas com espaço', () => {
    expect(markdownParaTiptap('a\nb')).toEqual(doc(p(t('a b'))))
  })
})

describe('ida e volta', () => {
  const casos = [
    'Texto simples.',
    'Gostei **muito** disso, *de verdade*.\n\nSegundo parágrafo.',
    '- um\n- **dois**\n\n1. primeiro\n2. segundo',
    '> citação com *ênfase*\n>\n> outra linha',
    'a ***forte*** b',
    'Ver [[nota:3f2a-11]] e [[livro:9b]]. 5 \\* 3',
    'linha 1\\\nlinha 2',
    '3. começa no três\n4. quatro',
  ]
  for (const md of casos) {
    it(JSON.stringify(md), () => {
      expect(tiptapParaMarkdown(markdownParaTiptap(md))).toBe(md)
    })
  }
})

describe('markdownParaTextoPuro', () => {
  it('remove marcações', () => {
    expect(markdownParaTextoPuro('> **Oi** *você*\n- item')).toBe('Oi você\nitem')
  })
})

describe('ligações [[tipo:id]]', () => {
  const lig = (id: string): NoTiptap => ({ type: 'ligacao', attrs: { id } })
  it('markdown → nó ligacao', () => {
    expect(markdownParaTiptap('ver [[nota:3f2a-11]] e [[livro:abc]].')).toEqual(
      doc(p(t('ver '), lig('nota:3f2a-11'), t(' e '), lig('livro:abc'), t('.'))),
    )
  })
  it('nó ligacao → markdown (marcas em volta não quebram o token)', () => {
    expect(tiptapParaMarkdown(doc(p(t('a ', 'bold'), lig('capitulo:x1'), t(' b'))))).toBe('**a** [[capitulo:x1]] b')
  })
  it('colchetes que não são ligação continuam texto', () => {
    expect(markdownParaTiptap('[[outra:coisa]] e [x]')).toEqual(doc(p(t('[[outra:coisa]] e [x]'))))
  })
  it('ida e volta com ligação em lista e citação', () => {
    const md = '- ver [[nota:11111111-2222-4333-8444-555555555555]]\n\n> [[livro:b1]] diz'
    expect(tiptapParaMarkdown(markdownParaTiptap(md))).toBe(md)
  })
  it('texto puro troca o token pelo título', () => {
    expect(markdownParaTextoPuro('Como em [[nota:n1]].', (tk) => (tk === 'nota:n1' ? 'Capítulo 2' : '?'))).toBe('Como em Capítulo 2.')
  })
})
