import type { Sincronizador } from './sincronizador'

/** Sincronizador ativo (um por vez). Módulo separado para evitar import circular. */
let atual: Sincronizador | null = null

export const lerAtual = () => atual
export function definirAtual(s: Sincronizador | null) { atual = s }
