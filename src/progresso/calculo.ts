import type { Livro, RegistroLeitura } from '../dados/tipos'

const DIA_MS = 86_400_000

/** 'AAAA-MM-DD' no fuso local. */
export function dataLocal(d: Date = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const dia = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${dia}`
}

function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DIA_MS)
}

function somarDias(data: string, n: number): string {
  return new Date(Date.parse(data + 'T00:00:00Z') + n * DIA_MS).toISOString().slice(0, 10)
}

export interface Progresso {
  paginaAtual: number
  total: number | null
  percentual: number | null // 0..100
  restantes: number | null
  mediaDiaria: number | null // páginas/dia na janela
  janelaDias: number
  previsao: string | null // data AAAA-MM-DD
  diasParaTerminar: number | null
}

/** Página atual = maior página final registrada (ignora excluídos). */
export function paginaAtual(registros: RegistroLeitura[]): number {
  return registros.reduce((max, r) => (r.deleted_at ? max : Math.max(max, r.pagina_final)), 0)
}

/**
 * Páginas lidas por dia. Não confia na `pagina_inicial` gravada: dois aparelhos offline podem
 * registrar a partir da mesma página (0→50 e 0→30) e a soma contaria em dobro. Em vez disso,
 * ordena os registros e conta só o avanço sobre a maior página já registrada antes.
 */
export function paginasPorDia(registros: RegistroLeitura[]): Map<string, number> {
  const ordenados = registros
    .filter((r) => !r.deleted_at)
    .sort((a, b) => a.data.localeCompare(b.data) || a.created_at.localeCompare(b.created_at) || a.pagina_final - b.pagina_final)
  const mapa = new Map<string, number>()
  let maior = 0
  for (const r of ordenados) {
    const lidas = Math.max(0, r.pagina_final - maior)
    maior = Math.max(maior, r.pagina_final)
    mapa.set(r.data, (mapa.get(r.data) ?? 0) + lidas)
  }
  return mapa
}

/**
 * Previsão = páginas restantes ÷ média diária dos últimos 14 dias (dias sem leitura contam como zero).
 * Se o livro começou há menos de 14 dias, usa os dias desde o início. Sem dados suficientes: null.
 */
export function calcularProgresso(
  livro: Pick<Livro, 'total_paginas' | 'iniciado_em'>,
  registros: RegistroLeitura[],
  hoje: string = dataLocal(),
): Progresso {
  const validos = registros.filter((r) => !r.deleted_at)
  const atual = paginaAtual(validos)
  const total = livro.total_paginas && livro.total_paginas > 0 ? livro.total_paginas : null
  const restantes = total === null ? null : Math.max(0, total - atual)
  const percentual = total === null ? null : Math.min(100, (atual / total) * 100)

  const primeiraData = validos.map((r) => r.data).sort()[0]
  const inicio = [livro.iniciado_em, primeiraData].filter(Boolean).sort()[0] as string | undefined

  let janelaDias = 0
  let mediaDiaria: number | null = null
  if (inicio) {
    janelaDias = Math.max(1, Math.min(14, diasEntre(inicio, hoje) + 1))
    const desde = somarDias(hoje, -(janelaDias - 1))
    let soma = 0
    for (const [data, lidas] of paginasPorDia(validos)) {
      if (data >= desde && data <= hoje) soma += lidas
    }
    mediaDiaria = soma > 0 ? soma / janelaDias : null
  }

  let previsao: string | null = null
  let diasParaTerminar: number | null = null
  if (restantes !== null && restantes > 0 && mediaDiaria) {
    diasParaTerminar = Math.ceil(restantes / mediaDiaria)
    previsao = somarDias(hoje, diasParaTerminar)
  }

  return { paginaAtual: atual, total, percentual, restantes, mediaDiaria, janelaDias, previsao, diasParaTerminar }
}
