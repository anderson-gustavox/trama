import { supabase } from '../auth/supabase'
import { aoAlterar, db, excluir, salvar, type BancoTrama } from '../dados/db'
import { definirAtual, lerAtual } from './atual'
import { reiniciarInfo } from './estado'
import type { ClienteRemoto } from './remoto'
import { criarSincronizador } from './sincronizador'
import { criarRemotoSupabase } from './supabaseRemoto'

export { IndicadorSync, useEstadoSync } from './IndicadorSync'
export { ConflitosNota } from './ConflitosNota'
export { descartarVersao, listarConflitos, restaurarVersao } from './conflitos'
export type { EstadoSync } from './estado'

const CHAVE_USUARIO = 'usuario_local'

/**
 * Liga a sincronização para o usuário logado. Chame depois do login.
 * Se o banco local tiver dados de OUTRO usuário, eles são apagados antes.
 * Gatilhos: agora, evento `online`, volta ao app (visibilitychange) e
 * 2 s depois de cada salvar/excluir. Retorna a função que desliga tudo.
 */
export function iniciarSync(userId: string, opcoes: { banco?: BancoTrama; remoto?: ClienteRemoto } = {}): () => void {
  const banco = opcoes.banco ?? db
  const remoto = opcoes.remoto ?? (supabase ? criarRemotoSupabase(supabase) : null)
  lerAtual()?.parar()
  definirAtual(null)
  if (!remoto) return () => {}

  const sinc = criarSincronizador({ banco, remoto, userId })
  definirAtual(sinc)

  const aoFicarOnline = () => { void sinc.sincronizarAgora() }
  const aoVoltar = () => { if (document.visibilityState === 'visible') void sinc.sincronizarAgora() }
  const cancelarAviso = aoAlterar(() => sinc.avisarAlteracao())
  window.addEventListener('online', aoFicarOnline)
  document.addEventListener('visibilitychange', aoVoltar)

  void (async () => {
    const dono = (await banco.meta.get(CHAVE_USUARIO))?.valor
    if (dono && dono !== userId) await limparBanco(banco)
    await banco.meta.put({ chave: CHAVE_USUARIO, valor: userId })
    await sinc.sincronizarAgora()
  })()

  return () => {
    sinc.parar()
    cancelarAviso()
    window.removeEventListener('online', aoFicarOnline)
    document.removeEventListener('visibilitychange', aoVoltar)
    if (lerAtual() === sinc) definirAtual(null)
  }
}

/** Roda um ciclo agora (ex.: botão "Tentar de novo"). Sem sync iniciada, não faz nada. */
export function sincronizarAgora(): Promise<void> {
  return lerAtual()?.sincronizarAgora() ?? Promise.resolve()
}

/**
 * Apaga todos os dados locais (livros, notas, fila, fotos, cursores).
 * Chame ao sair da conta. Alterações ainda não enviadas são perdidas:
 * se quiser avisar antes, confira `useEstadoSync().pendentes`.
 */
export async function limparDadosLocais(banco: BancoTrama = db): Promise<void> {
  const s = lerAtual()
  s?.parar()
  definirAtual(null)
  // Um ciclo em andamento ainda pode gravar o que puxou: espera terminar antes de
  // limpar, senão dados do usuário anterior sobrariam para o próximo.
  await s?.aguardar().catch(() => {})
  await limparBanco(banco)
}

async function limparBanco(banco: BancoTrama) {
  await banco.transaction('rw', banco.tables, async () => {
    await Promise.all(banco.tables.map((t) => t.clear()))
  })
  reiniciarInfo()
}

// Gancho só para os testes e2e (build com VITE_E2E=1). Em produção o Vite
// substitui a condição por false e o bloco some do bundle.
if (import.meta.env.VITE_E2E === '1') {
  ;(globalThis as Record<string, unknown>).__tramaE2E = { db, salvar, excluir, sincronizarAgora }
}
