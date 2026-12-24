import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BancoTrama, excluir, salvar } from '../dados/db'
import type { Livro, Nota } from '../dados/tipos'
import {
  buscarAlvos, extrairLigacoes, recalcularLigacoes, rotuloDoAlvo, substituirTokensPorRotulos, tokenLigacao,
} from './ligacoes'

const U = 'u1'
let banco: BancoTrama
beforeEach(() => { banco = new BancoTrama(`teste-${crypto.randomUUID()}`) })
afterEach(async () => { await banco.delete() })

const livro = (titulo: string, autores = ['Fulana']) => salvar(banco, 'books', U, {
  isbn_10: null, isbn_13: null, titulo, autores, editora: null, total_paginas: 100,
  capa_url: null, cor_principal: null, status: 'lendo', iniciado_em: null, terminado_em: null,
}) as Promise<Livro>
const nota = (book_id: string, trecho: string, comentario = '', chapter_id: string | null = null) =>
  salvar(banco, 'notes', U, { book_id, chapter_id, pagina: 3, trecho, comentario, foto_path: null }) as Promise<Nota>
const vivas = async (origem: string) =>
  (await banco.note_links.where('origem_note_id').equals(origem).toArray()).filter((l) => !l.deleted_at)

describe('extrairLigacoes', () => {
  it('lê os três tipos, sem repetir', () => {
    const a = '11111111-2222-4333-8444-555555555555'
    const b = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
    const md = `Ver [[nota:${a}]] e [[livro:${b}]], de novo [[nota:${a}]] e [[capitulo:${b}]]. Inválido: [[nota:123]]`
    expect(extrairLigacoes(md).map((t) => `${t.tipo}:${t.id}`)).toEqual([`nota:${a}`, `livro:${b}`, `capitulo:${b}`])
    expect(extrairLigacoes(null)).toEqual([])
  })
})

describe('recalcularLigacoes', () => {
  it('cria, mantém e remove conforme o texto, resolvendo o livro de destino', async () => {
    const l1 = await livro('Primeiro')
    const l2 = await livro('Segundo')
    const cap = await salvar(banco, 'chapters', U, { book_id: l2.id, numero: 4, titulo: 'Fim', ordem: 4 })
    const alvo = await nota(l2.id, 'alvo')
    const origem = await nota(l1.id, 'origem', `ver ${tokenLigacao('nota', alvo.id)} e ${tokenLigacao('capitulo', cap.id)} e ${tokenLigacao('livro', l1.id)}`)

    expect(await recalcularLigacoes(banco, U, origem)).toEqual({ criadas: 3, removidas: 0 })
    const ls = await vivas(origem.id)
    expect(ls.find((l) => l.destino_note_id === alvo.id)?.destino_book_id).toBe(l2.id)
    expect(ls.find((l) => l.destino_chapter_id === cap.id)?.destino_book_id).toBe(l2.id)
    expect(ls.find((l) => !l.destino_note_id && !l.destino_chapter_id)?.destino_book_id).toBe(l1.id)

    // idempotente
    expect(await recalcularLigacoes(banco, U, origem)).toEqual({ criadas: 0, removidas: 0 })

    // tirou a ligação do capítulo do texto
    const editada = { ...origem, comentario: `só ${tokenLigacao('nota', alvo.id)}` }
    expect(await recalcularLigacoes(banco, U, editada)).toEqual({ criadas: 0, removidas: 2 })
    expect((await vivas(origem.id)).map((l) => l.destino_note_id)).toEqual([alvo.id])

    // nota excluída: tudo que sai dela é removido
    expect(await recalcularLigacoes(banco, U, { ...editada, deleted_at: new Date().toISOString() })).toEqual({ criadas: 0, removidas: 1 })
    expect(await vivas(origem.id)).toHaveLength(0)
  })

  it('ignora alvos inexistentes, excluídos e a própria nota; remove duplicadas', async () => {
    const l = await livro('Livro')
    const apagada = await nota(l.id, 'apagada')
    await excluir(banco, 'notes', apagada.id)
    const n = await nota(l.id, 'n')
    const texto = `${tokenLigacao('nota', n.id)} ${tokenLigacao('nota', apagada.id)} ${tokenLigacao('nota', crypto.randomUUID())}`
    expect(await recalcularLigacoes(banco, U, { ...n, comentario: texto })).toEqual({ criadas: 0, removidas: 0 })

    const alvo = await nota(l.id, 'alvo')
    const d = { origem_note_id: n.id, destino_book_id: l.id, destino_chapter_id: null, destino_note_id: alvo.id }
    await salvar(banco, 'note_links', U, d)
    await salvar(banco, 'note_links', U, d)
    expect(await recalcularLigacoes(banco, U, { ...n, comentario: tokenLigacao('nota', alvo.id) })).toEqual({ criadas: 0, removidas: 1 })
  })
})

describe('buscarAlvos', () => {
  it('primeiro livros (todos), depois capítulos e notas do livro escolhido', async () => {
    const a = await livro('Memórias Póstumas', ['Machado de Assis'])
    await livro('Dom Casmurro', ['Machado de Assis'])
    await livro('A Hora da Estrela', ['Clarice Lispector'])
    const cap = await salvar(banco, 'chapters', U, { book_id: a.id, numero: 1, titulo: 'Óbito do autor', ordem: 1 })
    await nota(a.id, 'Ao verme que primeiro roeu as frias carnes', 'dedicatória', cap.id)
    await nota(a.id, 'Outro trecho', 'sobre a morte')

    expect((await buscarAlvos(banco, '')).map((x) => x.rotulo)).toEqual(['A Hora da Estrela', 'Dom Casmurro', 'Memórias Póstumas'])
    expect((await buscarAlvos(banco, 'memorias')).map((x) => x.rotulo)).toEqual(['Memórias Póstumas']) // sem acento
    expect((await buscarAlvos(banco, 'machado')).map((x) => x.rotulo)).toEqual(['Dom Casmurro', 'Memórias Póstumas'])

    const doLivro = await buscarAlvos(banco, '', a.id)
    expect(doLivro.map((x) => x.tipo)).toEqual(['livro', 'capitulo', 'nota', 'nota'])
    expect(doLivro[1]!.rotulo).toBe('Capítulo 1 · Óbito do autor')
    expect((await buscarAlvos(banco, 'verme', a.id)).map((x) => x.tipo)).toEqual(['nota'])
    expect((await buscarAlvos(banco, 'obito', a.id)).map((x) => x.tipo)).toEqual(['capitulo'])
    expect((await buscarAlvos(banco, 'morte', a.id))[0]!.token).toMatch(/^\[\[nota:/)
  })
})

describe('rotuloDoAlvo', () => {
  it('devolve o título atual (acompanha renomeações)', async () => {
    const l = await livro('Antigo')
    const cap = await salvar(banco, 'chapters', U, { book_id: l.id, numero: 2, titulo: null, ordem: 2 })
    const n = await nota(l.id, 'Um trecho bonito')
    expect(await rotuloDoAlvo(banco, tokenLigacao('livro', l.id))).toBe('Antigo')
    await salvar(banco, 'books', U, { ...l, titulo: 'Novo' })
    expect(await rotuloDoAlvo(banco, `livro:${l.id}`)).toBe('Novo')
    expect(await rotuloDoAlvo(banco, tokenLigacao('capitulo', cap.id))).toBe('Novo › Capítulo 2')
    expect(await rotuloDoAlvo(banco, tokenLigacao('nota', n.id))).toBe('Novo › Um trecho bonito')
    expect(await rotuloDoAlvo(banco, tokenLigacao('nota', crypto.randomUUID()))).toBeNull()
    expect(await substituirTokensPorRotulos(banco, `ver ${tokenLigacao('livro', l.id)}`)).toBe('ver [[Novo]]')
  })
})

describe('listarCitacoes', () => {
  it('lista origens vivas que apontam para a nota, uma vez cada', async () => {
    const { listarCitacoes } = await import('./CitadaEm')
    const l = await livro('Livro')
    const alvo = await nota(l.id, 'alvo')
    const a = await nota(l.id, 'cita uma vez', tokenLigacao('nota', alvo.id))
    const b = await nota(l.id, 'cita e será apagada', tokenLigacao('nota', alvo.id))
    await recalcularLigacoes(banco, U, a)
    await recalcularLigacoes(banco, U, b)
    await excluir(banco, 'notes', b.id)
    const c = await listarCitacoes(banco, alvo.id)
    expect(c.map((x) => x.nota.id)).toEqual([a.id])
    expect(c[0]!.livro?.titulo).toBe('Livro')
  })
})
