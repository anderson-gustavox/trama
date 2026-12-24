import type { BancoTrama } from '../dados/db'
import { atualizarInfo } from './estado'
import { executarCiclo, type ResultadoCiclo } from './motor'
import type { ClienteRemoto } from './remoto'

export const DEBOUNCE_MS = 2000
export const BACKOFF_MAX_MS = 5 * 60 * 1000

/** min(2^n × 1 s, 5 min) com variação de ±20%. `aleatorio` ∈ [0, 1). */
export function calcularBackoff(falhas: number, aleatorio: number = Math.random()): number {
  const base = Math.min(2 ** falhas * 1000, BACKOFF_MAX_MS)
  return Math.round(base * (0.8 + 0.4 * aleatorio))
}

export interface OpcoesSincronizador {
  banco: BancoTrama
  remoto: ClienteRemoto
  userId: string
  /** Temporizadores injetáveis (testes). */
  agendar?: (fn: () => void, ms: number) => unknown
  cancelar?: (id: unknown) => void
  aleatorio?: () => number
  /** Exclusão mútua entre abas (Web Locks). Padrão: navigator.locks se existir. */
  travar?: <T>(fn: () => Promise<T>) => Promise<T>
}

export interface Sincronizador {
  /** Roda um ciclo agora (ou logo após o atual terminar). */
  sincronizarAgora(): Promise<void>
  /** Pede um ciclo com debounce (usado depois de cada alteração local). */
  avisarAlteracao(): void
  parar(): void
  /** Resolve quando o ciclo em andamento (se houver) terminar. */
  aguardar(): Promise<void>
  /** Falhas seguidas (para o backoff). */
  readonly falhasSeguidas: number
}

function travaPadrao<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  return locks ? locks.request('trama-sync', fn) as Promise<T> : fn()
}

export function criarSincronizador(op: OpcoesSincronizador): Sincronizador {
  const agendar = op.agendar ?? ((fn, ms) => setTimeout(fn, ms))
  const cancelar = op.cancelar ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>))
  const aleatorio = op.aleatorio ?? Math.random
  const travar = op.travar ?? travaPadrao

  let parado = false
  let emAndamento: Promise<void> | null = null
  let repetir = false
  let falhas = 0
  let timerDebounce: unknown = null
  let timerRetry: unknown = null

  const limparTimer = (t: unknown) => { if (t !== null) cancelar(t) }

  async function umCiclo(): Promise<ResultadoCiclo> {
    atualizarInfo({ rodando: true })
    const r = await travar(() => executarCiclo({ banco: op.banco, remoto: op.remoto, userId: op.userId }))
    if (r.ok) {
      falhas = 0
      atualizarInfo({ rodando: false, erro: null, semConexao: false, itensComErro: r.itensComErro, ultimoSync: new Date().toISOString() })
    } else {
      falhas++
      const semConexao = r.erro?.tipo === 'rede'
      atualizarInfo({
        rodando: false,
        semConexao,
        erro: semConexao ? null : (r.erro?.message ?? 'erro desconhecido'),
        itensComErro: r.itensComErro,
      })
    }
    return r
  }

  async function laco() {
    do {
      repetir = false
      const r = await umCiclo()
      if (!r.ok && !parado) {
        limparTimer(timerRetry)
        timerRetry = agendar(() => { timerRetry = null; void s.sincronizarAgora() }, calcularBackoff(falhas, aleatorio()))
        return
      }
    } while (repetir && !parado)
  }

  const s: Sincronizador = {
    sincronizarAgora() {
      if (parado) return Promise.resolve()
      if (emAndamento) { repetir = true; return emAndamento }
      limparTimer(timerRetry); timerRetry = null
      emAndamento = laco().finally(() => { emAndamento = null })
      return emAndamento
    },
    avisarAlteracao() {
      if (parado) return
      limparTimer(timerDebounce)
      timerDebounce = agendar(() => { timerDebounce = null; void s.sincronizarAgora() }, DEBOUNCE_MS)
    },
    parar() {
      parado = true
      limparTimer(timerDebounce); limparTimer(timerRetry)
      timerDebounce = timerRetry = null
    },
    aguardar() { return emAndamento ?? Promise.resolve() },
    get falhasSeguidas() { return falhas },
  }
  return s
}
