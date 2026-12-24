import { describe, expect, it } from 'vitest'
import type { Capitulo, Nota } from '../dados/tipos'
import { agruparPorCapitulo, nomeDoCapitulo, proximaOrdem } from './agrupar'

const base = { user_id: 'u', updated_at: '2026-01-01T00:00:00.000Z', deleted_at: null }
const cap = (id: string, ordem: number | null, numero: number | null, titulo: string | null = null, created = '2026-01-01'): Capitulo =>
  ({ ...base, id, book_id: 'b', ordem, numero, titulo, created_at: created })
const nota = (id: string, chapter_id: string | null, pagina: number | null, created = '2026-01-01'): Nota =>
  ({ ...base, id, book_id: 'b', chapter_id, pagina, trecho: null, comentario: null, foto_path: null, created_at: created })

describe('agruparPorCapitulo', () => {
  it('agrupa pela ordem do capítulo, várias por capítulo, "Sem capítulo" no fim', () => {
    const caps = [cap('c2', 2, 2), cap('c1', 1, 1), cap('c3', 3, 3)]
    const notas = [nota('n1', 'c2', 50), nota('n2', null, 10), nota('n3', 'c1', 5), nota('n4', 'c2', 40), nota('n5', 'sumiu', 1)]
    const g = agruparPorCapitulo(notas, caps)
    expect(g.map((x) => x.capitulo?.id ?? null)).toEqual(['c1', 'c2', null])
    expect(g[1]!.notas.map((n) => n.id)).toEqual(['n4', 'n1'])
    expect(g[2]!.notas.map((n) => n.id)).toEqual(['n5', 'n2'])
  })
  it('ignora excluídos', () => {
    const caps = [{ ...cap('c1', 1, 1), deleted_at: 'x' }]
    const notas = [nota('n1', 'c1', 1), { ...nota('n2', null, 2), deleted_at: 'x' }]
    expect(agruparPorCapitulo(notas, caps)).toEqual([{ capitulo: null, notas: [notas[0]] }])
  })
  it('sem ordem: usa número e depois data de criação', () => {
    const caps = [cap('b', null, null, 'B', '2026-02-01'), cap('a', null, null, 'A', '2026-01-01'), cap('n', null, 1)]
    const notas = [nota('1', 'a', null), nota('2', 'b', null), nota('3', 'n', null)]
    expect(agruparPorCapitulo(notas, caps).map((g) => g.capitulo!.id)).toEqual(['n', 'a', 'b'])
  })
})

describe('nomeDoCapitulo', () => {
  it('formata', () => {
    expect(nomeDoCapitulo(cap('x', 1, 3, 'O fim'))).toBe('Capítulo 3 · O fim')
    expect(nomeDoCapitulo(cap('x', 1, null, 'Prólogo'))).toBe('Prólogo')
    expect(nomeDoCapitulo(cap('x', 1, null, null))).toBe('Capítulo sem título')
    expect(nomeDoCapitulo(null)).toBe('Sem capítulo')
  })
})

describe('proximaOrdem', () => {
  it('é o maior + 1', () => {
    expect(proximaOrdem([cap('a', 3, null), cap('b', null, null)])).toBe(4)
    expect(proximaOrdem([])).toBe(1)
  })
})
