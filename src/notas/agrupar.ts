import type { Capitulo, Nota } from '../dados/tipos'

export interface GrupoCapitulo {
  capitulo: Capitulo | null
  notas: Nota[]
}

/** "Capítulo 3 · O nome", "Capítulo 3", "O nome" ou "Sem título". */
export function nomeDoCapitulo(c: Capitulo | null | undefined): string {
  if (!c) return 'Sem capítulo'
  const num = c.numero != null ? `Capítulo ${c.numero}` : ''
  const titulo = c.titulo?.trim() ?? ''
  return [num, titulo].filter(Boolean).join(' · ') || 'Capítulo sem título'
}

function chaveCapitulo(c: Capitulo): [number, number, string] {
  return [c.ordem ?? Number.MAX_SAFE_INTEGER, c.numero ?? Number.MAX_SAFE_INTEGER, c.created_at]
}

export function ordenarCapitulos(capitulos: Capitulo[]): Capitulo[] {
  return [...capitulos].sort((a, b) => {
    const [ao, an, ac] = chaveCapitulo(a), [bo, bn, bc] = chaveCapitulo(b)
    return ao - bo || an - bn || ac.localeCompare(bc)
  })
}

/** Dentro do capítulo: por página (sem página no fim) e depois por criação. */
export function ordenarNotas(notas: Nota[]): Nota[] {
  return [...notas].sort((a, b) =>
    (a.pagina ?? Number.MAX_SAFE_INTEGER) - (b.pagina ?? Number.MAX_SAFE_INTEGER) || a.created_at.localeCompare(b.created_at),
  )
}

/**
 * Agrupa as notas pela ordem dos capítulos; "Sem capítulo" fica no fim.
 * Ignora excluídos e capítulos sem notas. Nota com capítulo inexistente vai para "Sem capítulo".
 */
export function agruparPorCapitulo(notas: Nota[], capitulos: Capitulo[]): GrupoCapitulo[] {
  const vivas = notas.filter((n) => !n.deleted_at)
  const caps = ordenarCapitulos(capitulos.filter((c) => !c.deleted_at))
  const ids = new Set(caps.map((c) => c.id))
  const grupos: GrupoCapitulo[] = caps
    .map((capitulo) => ({ capitulo, notas: ordenarNotas(vivas.filter((n) => n.chapter_id === capitulo.id)) }))
    .filter((g) => g.notas.length)
  const soltas = vivas.filter((n) => !n.chapter_id || !ids.has(n.chapter_id))
  if (soltas.length) grupos.push({ capitulo: null, notas: ordenarNotas(soltas) })
  return grupos
}

/** Próxima posição para um capítulo criado na hora. */
export function proximaOrdem(capitulos: Capitulo[]): number {
  return capitulos.reduce((max, c) => Math.max(max, c.ordem ?? 0), 0) + 1
}
