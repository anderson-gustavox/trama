import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BancoTrama, excluir, salvar } from './db'

let banco: BancoTrama
beforeEach(() => { banco = new BancoTrama(`teste-${crypto.randomUUID()}`) })
afterEach(async () => { await banco.delete() })

const livro = {
  isbn_10: null, isbn_13: '9788535914849', titulo: 'Teste', autores: ['Fulano'], editora: null,
  total_paginas: 200, capa_url: null, cor_principal: null, status: 'lendo' as const,
  iniciado_em: null, terminado_em: null,
}

describe('salvar', () => {
  it('cria registro com campos comuns e coloca na fila', async () => {
    const r = await salvar(banco, 'books', 'u1', livro)
    expect(r.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(r.user_id).toBe('u1')
    expect(r.deleted_at).toBeNull()
    expect(await banco.fila_sync.count()).toBe(1)
  })

  it('editar mantém created_at e não duplica na fila', async () => {
    const r = await salvar(banco, 'books', 'u1', livro)
    const r2 = await salvar(banco, 'books', 'u1', { ...r, titulo: 'Novo' })
    expect(r2.created_at).toBe(r.created_at)
    expect((await banco.books.get(r.id))?.titulo).toBe('Novo')
    expect(await banco.fila_sync.count()).toBe(1)
  })
})

describe('excluir', () => {
  it('faz exclusão lógica', async () => {
    const r = await salvar(banco, 'books', 'u1', livro)
    await excluir(banco, 'books', r.id)
    const apagado = await banco.books.get(r.id)
    expect(apagado?.deleted_at).not.toBeNull()
  })
})

describe('atualizarCampos', () => {
  it('altera só os campos pedidos, preservando edição feita no meio', async () => {
    const { atualizarCampos } = await import('./db')
    const r = await salvar(banco, 'books', 'u1', livro)
    await salvar(banco, 'books', 'u1', { ...r, titulo: 'Editado pelo usuário' })
    await banco.fila_sync.clear()
    const novo = await atualizarCampos(banco, 'books', r.id, { cor_principal: '#123456' }, (a) => a.capa_url === r.capa_url)
    expect(novo?.titulo).toBe('Editado pelo usuário')
    expect(novo?.cor_principal).toBe('#123456')
    expect(await banco.fila_sync.count()).toBe(1)
    expect(await atualizarCampos(banco, 'books', r.id, { cor_principal: '#000000' }, () => false)).toBeNull()
  })
})
