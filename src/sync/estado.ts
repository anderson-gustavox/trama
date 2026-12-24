/** Estado exibido ao usuário (os 4 estados da especificação). */
export type EstadoSync = 'local' | 'sincronizando' | 'sincronizado' | 'erro'

/** Estado interno do motor, combinado com a fila para gerar o EstadoSync. */
export interface InfoSync {
  rodando: boolean
  /** Mensagem do último erro que não é de rede (null se o último ciclo foi bem). */
  erro: string | null
  /** Itens da fila com erro definitivo (precisam de ação do usuário). */
  itensComErro: number
  /** ISO do último ciclo completo sem erro. */
  ultimoSync: string | null
  /** Último ciclo parou por falta de rede ou de sessão. */
  semConexao: boolean
}

let info: InfoSync = { rodando: false, erro: null, itensComErro: 0, ultimoSync: null, semConexao: false }
const inscritos = new Set<() => void>()

export function lerInfo(): InfoSync { return info }

export function atualizarInfo(parcial: Partial<InfoSync>) {
  info = { ...info, ...parcial }
  for (const fn of inscritos) fn()
}

export function inscreverInfo(fn: () => void): () => void {
  inscritos.add(fn)
  return () => { inscritos.delete(fn) }
}

export function reiniciarInfo() {
  atualizarInfo({ rodando: false, erro: null, itensComErro: 0, ultimoSync: null, semConexao: false })
}

/** Regra única de derivação do estado (testável sem React). */
export function derivarEstado(i: InfoSync, pendentes: number, online: boolean): EstadoSync {
  if (i.rodando) return 'sincronizando'
  if (i.erro || i.itensComErro > 0) return 'erro'
  if (pendentes > 0 || !online || i.semConexao || !i.ultimoSync) return 'local'
  return 'sincronizado'
}
