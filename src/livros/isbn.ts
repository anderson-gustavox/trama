/** Deixa só dígitos e X. */
export function limparIsbn(v: string): string {
  return v.replace(/[^\dXx]/g, '').toUpperCase()
}

export function isbn10Valido(v: string): boolean {
  if (!/^\d{9}[\dX]$/.test(v)) return false
  let soma = 0
  for (let i = 0; i < 10; i++) {
    const c = v[i]!
    soma += (10 - i) * (c === 'X' ? 10 : Number(c))
  }
  return soma % 11 === 0
}

export function isbn13Valido(v: string): boolean {
  if (!/^97[89]\d{10}$/.test(v)) return false
  let soma = 0
  for (let i = 0; i < 13; i++) soma += Number(v[i]) * (i % 2 === 0 ? 1 : 3)
  return soma % 10 === 0
}

export function isbn10Para13(v: string): string {
  const base = '978' + v.slice(0, 9)
  let soma = 0
  for (let i = 0; i < 12; i++) soma += Number(base[i]) * (i % 2 === 0 ? 1 : 3)
  return base + ((10 - (soma % 10)) % 10)
}

/** Só existe ISBN-10 para ISBN-13 que começa com 978. */
export function isbn13Para10(v: string): string | null {
  if (!v.startsWith('978')) return null
  const base = v.slice(3, 12)
  let soma = 0
  for (let i = 0; i < 9; i++) soma += (10 - i) * Number(base[i])
  const d = (11 - (soma % 11)) % 11
  return base + (d === 10 ? 'X' : String(d))
}

export interface IsbnNormalizado {
  isbn10: string | null
  isbn13: string
}

/** Valida (com dígito verificador) e devolve as duas formas; null se inválido. */
export function normalizarIsbn(entrada: string): IsbnNormalizado | null {
  const v = limparIsbn(entrada)
  if (v.length === 10 && isbn10Valido(v)) return { isbn10: v, isbn13: isbn10Para13(v) }
  if (v.length === 13 && isbn13Valido(v)) return { isbn10: isbn13Para10(v), isbn13: v }
  return null
}

/** Mensagem de erro amigável para o campo de ISBN (null = ok ou vazio). */
export function erroIsbn(entrada: string): string | null {
  const v = limparIsbn(entrada)
  if (!v) return null
  if (v.length !== 10 && v.length !== 13) return 'O ISBN tem 10 ou 13 dígitos.'
  return normalizarIsbn(v) ? null : 'Esse ISBN não confere. Verifique os dígitos.'
}
