import { excluir, salvar, type BancoTrama } from '../dados/db'
import type { ConflitoNota, Nota } from '../dados/tipos'

/** Versões guardadas (não descartadas) de uma nota, da mais recente para a mais antiga. */
export async function listarConflitos(banco: BancoTrama, noteId: string): Promise<ConflitoNota[]> {
  const lista = await banco.note_conflicts.where('note_id').equals(noteId).toArray()
  return lista
    .filter((c) => !c.deleted_at)
    .sort((a, b) => (a.detectado_em < b.detectado_em ? 1 : -1))
}

/**
 * Restaura uma versão guardada: o conteúdo dela vai para a nota, a versão ATUAL
 * da nota vira um novo conflito (nada some) e a versão restaurada é descartada.
 */
export async function restaurarVersao(banco: BancoTrama, conflitoId: string): Promise<Nota> {
  const conflito = await banco.note_conflicts.get(conflitoId)
  if (!conflito || conflito.deleted_at) throw new Error('Versão não encontrada')
  const nota = await banco.notes.get(conflito.note_id)
  if (!nota) throw new Error('Nota não encontrada')

  await salvar(banco, 'note_conflicts', nota.user_id, {
    note_id: nota.id,
    trecho: nota.trecho,
    comentario: nota.comentario,
    versao_original: { ...nota },
    detectado_em: new Date().toISOString(),
  })
  const restaurada = await salvar(banco, 'notes', nota.user_id, {
    ...nota,
    trecho: conflito.trecho,
    comentario: conflito.comentario,
  })
  await excluir(banco, 'note_conflicts', conflito.id)
  return restaurada
}

/** Descarta uma versão guardada (exclusão lógica, sincronizada). */
export function descartarVersao(banco: BancoTrama, conflitoId: string): Promise<void> {
  return excluir(banco, 'note_conflicts', conflitoId)
}
