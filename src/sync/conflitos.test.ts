import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BancoTrama, salvar } from '../dados/db'
import type { Nota } from '../dados/tipos'
import { descartarVersao, listarConflitos, restaurarVersao } from './conflitos'

const U = '11111111-1111-1111-1111-111111111111'
let banco: BancoTrama
let nota: Nota

beforeEach(async () => {
  banco = new BancoTrama(`teste-${crypto.randomUUID()}`)
  nota = await salvar(banco, 'notes', U, {
    book_id: crypto.randomUUID(), chapter_id: null, pagina: 10,
    trecho: 'trecho do PC', comentario: 'comentário do PC', foto_path: null,
  })
})
afterEach(async () => { await banco.delete() })

const guardar = (trecho: string, comentario: string, detectado_em: string) =>
  salvar(banco, 'note_conflicts', U, { note_id: nota.id, trecho, comentario, versao_original: null, detectado_em })

describe('conflitos de nota', () => {
  it('lista só os não descartados, do mais recente ao mais antigo', async () => {
    const a = await guardar('a', 'a', '2026-12-01T00:00:00.000Z')
    await guardar('b', 'b', '2026-12-02T00:00:00.000Z')
    await descartarVersao(banco, a.id)
    const lista = await listarConflitos(banco, nota.id)
    expect(lista.map((c) => c.trecho)).toEqual(['b'])
  })

  it('restaurar põe o conteúdo na nota e guarda a versão atual como novo conflito', async () => {
    const c = await guardar('trecho do celular', 'comentário do celular', '2026-12-01T00:00:00.000Z')
    await banco.fila_sync.clear()

    const restaurada = await restaurarVersao(banco, c.id)
    expect(restaurada.trecho).toBe('trecho do celular')
    expect(restaurada.comentario).toBe('comentário do celular')
    expect(restaurada.pagina).toBe(10) // outros campos preservados
    expect((await banco.notes.get(nota.id))?.comentario).toBe('comentário do celular')

    const lista = await listarConflitos(banco, nota.id)
    expect(lista).toHaveLength(1)
    expect(lista[0]!.comentario).toBe('comentário do PC') // nada sumiu
    expect((await banco.note_conflicts.get(c.id))?.deleted_at).toBeTruthy()

    // tudo vai para a fila de sincronização: nota, conflito novo e conflito descartado
    const fila = await banco.fila_sync.toArray()
    expect(fila.map((i) => i.tabela).sort()).toEqual(['note_conflicts', 'note_conflicts', 'notes'])
  })

  it('restaurar versão inexistente ou descartada falha', async () => {
    const c = await guardar('x', 'x', '2026-12-01T00:00:00.000Z')
    await descartarVersao(banco, c.id)
    await expect(restaurarVersao(banco, c.id)).rejects.toThrow()
    await expect(restaurarVersao(banco, crypto.randomUUID())).rejects.toThrow()
  })
})
