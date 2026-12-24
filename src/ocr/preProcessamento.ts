/**
 * Pré-processamento da imagem antes do OCR.
 * As funções sobre pixels são puras (testadas); `prepararImagem` usa canvas no navegador.
 */

export const LADO_MAXIMO_OCR = 2000

/** Reduz mantendo a proporção para que o maior lado não passe de `max`. Nunca amplia. */
export function calcularDimensoes(largura: number, altura: number, max = LADO_MAXIMO_OCR) {
  const escala = Math.min(1, max / Math.max(largura, altura))
  return { largura: Math.max(1, Math.round(largura * escala)), altura: Math.max(1, Math.round(altura * escala)) }
}

/** RGBA → luminância (0–255) por pixel (Rec. 601, como o Tesseract). */
export function paraTonsDeCinza(rgba: Uint8ClampedArray): Uint8ClampedArray {
  const cinza = new Uint8ClampedArray(rgba.length / 4)
  for (let i = 0, j = 0; i < rgba.length; i += 4, j++) {
    cinza[j] = 0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!
  }
  return cinza
}

/**
 * Estica o histograma: os percentis `corte` e `1 - corte` viram 0 e 255.
 * Melhora fotos lavadas ou com pouca luz.
 */
export function esticarContraste(cinza: Uint8ClampedArray, corte = 0.01): Uint8ClampedArray {
  const hist = new Uint32Array(256)
  for (const v of cinza) hist[v] = hist[v]! + 1
  const limite = cinza.length * corte
  let min = 0, max = 255, acc = 0
  for (let v = 0; v < 256; v++) { acc += hist[v]!; if (acc > limite) { min = v; break } }
  acc = 0
  for (let v = 255; v >= 0; v--) { acc += hist[v]!; if (acc > limite) { max = v; break } }
  if (max - min < 1) return cinza.slice()
  const fator = 255 / (max - min)
  return cinza.map((v) => (v - min) * fator)
}

/** Filtro de mediana 3×3: remove ruído de câmera (pontinhos) sem borrar as bordas das letras. */
export function filtroMediana3(cinza: Uint8ClampedArray, largura: number, altura: number): Uint8ClampedArray {
  const saida = new Uint8ClampedArray(cinza.length)
  const janela = new Uint8Array(9)
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      let k = 0
      for (let dy = -1; dy <= 1; dy++) {
        const yy = Math.min(altura - 1, Math.max(0, y + dy))
        for (let dx = -1; dx <= 1; dx++) {
          const xx = Math.min(largura - 1, Math.max(0, x + dx))
          janela[k++] = cinza[yy * largura + xx]!
        }
      }
      janela.sort()
      saida[y * largura + x] = janela[4]!
    }
  }
  return saida
}

/** Limiar de Otsu: valor que melhor separa texto e fundo. */
export function limiarOtsu(cinza: Uint8ClampedArray): number {
  const hist = new Uint32Array(256)
  for (const v of cinza) hist[v] = hist[v]! + 1
  const total = cinza.length
  let soma = 0
  for (let v = 0; v < 256; v++) soma += v * hist[v]!
  let somaFundo = 0, pesoFundo = 0, melhor = 0, limiar = 127
  for (let v = 0; v < 256; v++) {
    pesoFundo += hist[v]!
    if (!pesoFundo) continue
    const pesoFrente = total - pesoFundo
    if (!pesoFrente) break
    somaFundo += v * hist[v]!
    const mediaFundo = somaFundo / pesoFundo
    const mediaFrente = (soma - somaFundo) / pesoFrente
    const variancia = pesoFundo * pesoFrente * (mediaFundo - mediaFrente) ** 2
    if (variancia > melhor) { melhor = variancia; limiar = v }
  }
  return limiar
}

/**
 * Binarização adaptativa de Sauvola (média e desvio padrão locais via imagens integrais).
 * Lida melhor que Otsu global com sombra e página curva, e não transforma o ruído
 * de um fundo uniforme em pontinhos (onde o desvio local é baixo, o limiar fica bem abaixo da média).
 * `janela` em pixels; `k` controla a sensibilidade (0.2–0.5).
 */
export function binarizarAdaptativo(
  cinza: Uint8ClampedArray, largura: number, altura: number, janela = 31, k = 0.2,
): Uint8ClampedArray {
  const L = largura + 1
  const soma = new Float64Array(L * (altura + 1))
  const somaQ = new Float64Array(L * (altura + 1))
  for (let y = 0; y < altura; y++) {
    let linha = 0, linhaQ = 0
    for (let x = 0; x < largura; x++) {
      const v = cinza[y * largura + x]!
      linha += v
      linhaQ += v * v
      soma[(y + 1) * L + x + 1] = soma[y * L + x + 1]! + linha
      somaQ[(y + 1) * L + x + 1] = somaQ[y * L + x + 1]! + linhaQ
    }
  }
  const r = Math.floor(janela / 2)
  const R = 128
  const saida = new Uint8ClampedArray(cinza.length)
  for (let y = 0; y < altura; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(altura, y + r + 1)
    for (let x = 0; x < largura; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(largura, x + r + 1)
      const area = (x1 - x0) * (y1 - y0)
      const s = soma[y1 * L + x1]! - soma[y0 * L + x1]! - soma[y1 * L + x0]! + soma[y0 * L + x0]!
      const q = somaQ[y1 * L + x1]! - somaQ[y0 * L + x1]! - somaQ[y1 * L + x0]! + somaQ[y0 * L + x0]!
      const media = s / area
      const desvio = Math.sqrt(Math.max(0, q / area - media * media))
      const limiar = media * (1 + k * (desvio / R - 1))
      saida[y * largura + x] = cinza[y * largura + x]! < limiar ? 0 : 255
    }
  }
  return saida
}

export type ModoBinarizacao = 'nenhuma' | 'otsu' | 'adaptativa'

export interface OpcoesPreProcessamento {
  /** Graus, múltiplo de 90, aplicado depois da correção EXIF. */
  rotacao?: number
  binarizacao?: ModoBinarizacao
  ladoMaximo?: number
}

/** Pipeline sobre pixels: cinza → contraste → (binarização). Devolve RGBA. */
export function processarPixels(
  rgba: Uint8ClampedArray, largura: number, altura: number, binarizacao: ModoBinarizacao = 'adaptativa',
): Uint8ClampedArray {
  let cinza = esticarContraste(filtroMediana3(paraTonsDeCinza(rgba), largura, altura))
  if (binarizacao === 'otsu') {
    const t = limiarOtsu(cinza)
    cinza = cinza.map((v) => (v > t ? 255 : 0))
  } else if (binarizacao === 'adaptativa') {
    cinza = binarizarAdaptativo(cinza, largura, altura, Math.max(15, Math.round(Math.min(largura, altura) / 40) | 1))
  }
  const saida = new Uint8ClampedArray(rgba.length)
  for (let i = 0, j = 0; j < cinza.length; i += 4, j++) {
    saida[i] = saida[i + 1] = saida[i + 2] = cinza[j]!
    saida[i + 3] = 255
  }
  return saida
}

/**
 * Navegador: decodifica (respeitando a orientação EXIF), gira, reduz e aplica `processarPixels`.
 * Devolve um canvas pronto para o motor de OCR.
 */
export async function prepararImagem(imagem: Blob, opcoes: OpcoesPreProcessamento = {}): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(imagem, { imageOrientation: 'from-image' })
  const rot = (((opcoes.rotacao ?? 0) % 360) + 360) % 360
  const deitado = rot === 90 || rot === 270
  const { largura, altura } = calcularDimensoes(
    deitado ? bitmap.height : bitmap.width,
    deitado ? bitmap.width : bitmap.height,
    opcoes.ladoMaximo ?? LADO_MAXIMO_OCR,
  )
  const canvas = document.createElement('canvas')
  canvas.width = largura
  canvas.height = altura
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(largura / 2, altura / 2)
  ctx.rotate((rot * Math.PI) / 180)
  const [w, h] = deitado ? [altura, largura] : [largura, altura]
  ctx.drawImage(bitmap, -w / 2, -h / 2, w, h)
  bitmap.close()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  const dados = ctx.getImageData(0, 0, largura, altura)
  dados.data.set(processarPixels(dados.data, largura, altura, opcoes.binarizacao))
  ctx.putImageData(dados, 0, 0)
  return canvas
}
