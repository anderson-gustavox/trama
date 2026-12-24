import { describe, expect, it } from 'vitest'
import type { Capitulo, LigacaoNota, Livro, Nota } from '../dados/tipos'
import { corDoLivro, gerarEntradaDeTeste, montarGrafo } from './dados'

const base = { user_id: 'u', created_at: 'x', updated_at: 'x', deleted_at: null as string | null }
const livro = (id: string, cor: string | null = null): Livro => ({
  ...base, id, isbn_10: null, isbn_13: null, titulo: `Livro ${id}`, autores: [], editora: null, total_paginas: 1,
  capa_url: null, cor_principal: cor, status: 'lendo', iniciado_em: null, terminado_em: null,
})
const nota = (id: string, book_id: string): Nota => ({ ...base, id, book_id, chapter_id: null, pagina: 1, trecho: `t${id}`, comentario: null, foto_path: null })
const lig = (o: string, b: string, n: string | null, c: string | null = null): LigacaoNota =>
  ({ ...base, id: `${o}${n}${c}`, origem_note_id: o, destino_book_id: b, destino_chapter_id: c, destino_note_id: n })

describe('corDoLivro', () => {
  it('usa a cor da capa, clareia as escuras e cai na paleta sem cor', () => {
    expect(corDoLivro({ id: 'a', cor_principal: '#ff6ca8' })).toBe('#ff6ca8')
    const escura = corDoLivro({ id: 'a', cor_principal: '#101020' })
    expect(parseInt(escura.slice(1, 3), 16)).toBeGreaterThan(0x80)
    expect(corDoLivro({ id: 'a', cor_principal: null })).toMatch(/^#[0-9a-f]{6}$/)
    expect(corDoLivro({ id: 'a', cor_principal: null })).toBe(corDoLivro({ id: 'a', cor_principal: 'ruim' }))
  })
})

describe('montarGrafo', () => {
  const cap: Capitulo = { ...base, id: 'c1', book_id: 'B', numero: 1, titulo: null, ordem: 1 }
  const entrada = {
    livros: [livro('A', '#8b7cff'), livro('B'), { ...livro('X'), deleted_at: 'y' }],
    capitulos: [cap],
    notas: [nota('1', 'A'), nota('2', 'A'), nota('3', 'B'), { ...nota('4', 'B'), deleted_at: 'y' }, nota('5', 'X')],
    ligacoes: [lig('1', 'A', '2'), lig('1', 'B', '3'), lig('2', 'B', null, 'c1'), lig('3', 'B', null), lig('1', 'B', '4'),
      { ...lig('2', 'A', '1'), deleted_at: 'y' }, lig('1', 'A', '2')],
  }

  it('biblioteca: notas vivas, âncoras de livro/capítulo e sem linhas repetidas', () => {
    const g = montarGrafo(entrada)
    expect(g.nodes.map((n) => n.id).sort()).toEqual(['1', '2', '3', 'capitulo:c1', 'livro:B'])
    expect(g.links).toHaveLength(4)
    expect(g.nodes.find((n) => n.id === '1')!.grau).toBe(2)
    expect(g.nodes.find((n) => n.id === '1')!.cor).toBe('#8b7cff')
  })

  it('um livro: só as notas e âncoras desse livro', () => {
    const g = montarGrafo(entrada, { livroId: 'A' })
    expect(g.nodes.map((n) => n.id).sort()).toEqual(['1', '2'])
    expect(g.links).toEqual([{ source: '1', target: '2' }])
  })

  it('filtro esconde livros', () => {
    const g = montarGrafo(entrada, { ocultos: new Set(['B']) })
    expect(g.nodes.map((n) => n.id).sort()).toEqual(['1', '2'])
  })

  it('gerador de teste produz 500 notas e até 800 ligações', () => {
    const g = montarGrafo(gerarEntradaDeTeste())
    expect(g.nodes).toHaveLength(500)
    expect(g.links.length).toBeGreaterThan(700)
  })
})
