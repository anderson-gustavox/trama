/** Cache no localStorage (mesma regra do projeto anterior): achou → 60 dias; não achou → 7 dias. */
const DIA = 86_400_000
const PREFIXO = 'trama:livro:'

export function lerCache<T>(chave: string): T | undefined {
  try {
    const bruto = localStorage.getItem(PREFIXO + chave)
    if (!bruto) return undefined
    const x = JSON.parse(bruto) as { t: number; ok: boolean; v: T }
    if (Date.now() - x.t < (x.ok ? 60 : 7) * DIA) return x.v
  } catch { /* ignora */ }
  return undefined
}

export function gravarCache<T>(chave: string, v: T, ok: boolean): void {
  // Sem internet não grava "não achou" (pode ter sido só falta de conexão)
  if (!ok && typeof navigator !== 'undefined' && navigator.onLine === false) return
  try {
    localStorage.setItem(PREFIXO + chave, JSON.stringify({ t: Date.now(), ok, v }))
  } catch { /* cota cheia: ignora */ }
}

/** Fila com limite de concorrência. */
export function criarFila(max: number) {
  const pendentes: Array<() => Promise<void>> = []
  let ativas = 0
  const proxima = () => {
    while (ativas < max && pendentes.length) {
      ativas++
      pendentes.shift()!().finally(() => { ativas--; proxima() })
    }
  }
  return <T>(tarefa: () => Promise<T>): Promise<T | null> =>
    new Promise((ok) => {
      pendentes.push(() => tarefa().catch(() => null).then(ok))
      proxima()
    })
}
