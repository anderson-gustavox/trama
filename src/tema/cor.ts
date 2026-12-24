/** Utilidades de cor: contraste WCAG e cor dominante de uma capa. */

export type Rgb = [number, number, number]

export function hexParaRgb(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1]!, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function rgbParaHex([r, g, b]: Rgb): string {
  return '#' + [r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')
}

function canal(c: number): number {
  const s = c / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

export function luminancia([r, g, b]: Rgb): number {
  return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b)
}

export function contraste(a: Rgb, b: Rgb): number {
  const [l1, l2] = [luminancia(a), luminancia(b)].sort((x, y) => y - x) as [number, number]
  return (l1 + 0.05) / (l2 + 0.05)
}

/**
 * Escurece a cor da capa até o texto branco ter contraste ≥ alvo sobre ela.
 * Usada como fundo da página do livro (texto sempre branco).
 */
export function corDeFundoLegivel(cor: Rgb, alvo = 4.5): Rgb {
  const branco: Rgb = [255, 255, 255]
  let atual: Rgb = [...cor]
  for (let i = 0; i < 40 && contraste(atual, branco) < alvo; i++) {
    atual = atual.map((c) => c * 0.92) as Rgb
  }
  return atual.map(Math.round) as Rgb
}

/** Cor dominante "vibrante" de uma imagem (precisa ser same-origin ou com CORS). */
export function corDominante(img: HTMLImageElement): Rgb | null {
  try {
    const lado = 32
    const canvas = document.createElement('canvas')
    canvas.width = lado
    canvas.height = lado
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, lado, lado)
    const { data } = ctx.getImageData(0, 0, lado, lado)
    // Agrupa em baldes de 4 bits por canal; pesa por saturação para evitar cinza/branco.
    const baldes = new Map<number, { peso: number; r: number; g: number; b: number }>()
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!
      const max = Math.max(r, g, b), min = Math.min(r, g, b)
      const sat = max === 0 ? 0 : (max - min) / max
      const peso = 0.15 + sat * (max > 30 && max < 245 ? 1 : 0.2)
      const chave = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
      const bal = baldes.get(chave) ?? { peso: 0, r: 0, g: 0, b: 0 }
      bal.peso += peso; bal.r += r * peso; bal.g += g * peso; bal.b += b * peso
      baldes.set(chave, bal)
    }
    let melhor: { peso: number; r: number; g: number; b: number } | null = null
    for (const bal of baldes.values()) if (!melhor || bal.peso > melhor.peso) melhor = bal
    if (!melhor) return null
    return [melhor.r / melhor.peso, melhor.g / melhor.peso, melhor.b / melhor.peso]
  } catch {
    return null // canvas "sujo" por CORS
  }
}

/** Carrega a imagem com CORS e extrai a cor; null se não for possível. */
export function extrairCorDaUrl(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.referrerPolicy = 'no-referrer'
    img.onload = () => {
      const cor = corDominante(img)
      resolve(cor ? rgbParaHex(cor) : null)
    }
    img.onerror = () => resolve(null)
    img.src = url
  })
}
