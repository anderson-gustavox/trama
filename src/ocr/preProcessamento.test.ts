import { describe, expect, it } from 'vitest'
import {
  binarizarAdaptativo, calcularDimensoes, filtroMediana3, esticarContraste, limiarOtsu, paraTonsDeCinza, processarPixels,
} from './preProcessamento'

describe('calcularDimensoes', () => {
  it('reduz o maior lado para o máximo, mantendo proporção', () => {
    expect(calcularDimensoes(4000, 3000, 2000)).toEqual({ largura: 2000, altura: 1500 })
    expect(calcularDimensoes(3000, 6000, 2000)).toEqual({ largura: 1000, altura: 2000 })
  })
  it('não amplia imagens pequenas', () => {
    expect(calcularDimensoes(800, 600, 2000)).toEqual({ largura: 800, altura: 600 })
  })
})

describe('paraTonsDeCinza', () => {
  it('converte RGBA em luminância', () => {
    const px = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255])
    expect([...paraTonsDeCinza(px)]).toEqual([255, 0, 76])
  })
})

describe('esticarContraste', () => {
  it('leva o intervalo usado para 0–255', () => {
    const cinza = new Uint8ClampedArray([100, 110, 120, 130, 140, 150])
    const r = esticarContraste(cinza, 0)
    expect(r[0]).toBe(0)
    expect(r[5]).toBe(255)
  })
  it('imagem uniforme não quebra', () => {
    expect([...esticarContraste(new Uint8ClampedArray([90, 90, 90]))]).toEqual([90, 90, 90])
  })
})

describe('limiarOtsu', () => {
  it('separa duas populações', () => {
    const cinza = new Uint8ClampedArray([...Array(50).fill(30), ...Array(50).fill(220)])
    const t = limiarOtsu(cinza)
    expect(t).toBeGreaterThanOrEqual(30)
    expect(t).toBeLessThan(220)
  })
})

describe('binarizarAdaptativo', () => {
  it('detecta texto escuro mesmo com fundo em degradê (sombra)', () => {
    const w = 60, h = 10
    const cinza = new Uint8ClampedArray(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cinza[y * w + x] = 120 + x * 2 // fundo 120→238
    cinza[5 * w + 5] = 60 // "letra" na parte escura
    cinza[5 * w + 55] = 170 // "letra" na parte clara (mais clara que o fundo da esquerda!)
    const b = binarizarAdaptativo(cinza, w, h, 15)
    expect(b[5 * w + 5]).toBe(0)
    expect(b[5 * w + 55]).toBe(0)
    expect(b[5 * w + 30]).toBe(255)
  })
})

describe('binarizarAdaptativo: fundo com ruído', () => {
  it('fundo claro uniforme com ruído continua branco', () => {
    const w = 40, h = 40
    const cinza = new Uint8ClampedArray(w * h).map((_, i) => 230 + ((i * 7919) % 41) - 20) // 210–250
    const b = binarizarAdaptativo(cinza, w, h, 15)
    expect(b.filter((v) => v === 0).length).toBe(0)
  })
})

describe('processarPixels', () => {
  it('devolve RGBA opaco em preto e branco', () => {
    const rgba = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 10, 10, 10, 255, 250, 250, 250, 255])
    const r = processarPixels(rgba, 2, 2, 'otsu')
    expect([...r]).toEqual([0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255])
  })
})

describe('filtroMediana3', () => {
  it('remove pixel isolado (ruído) e preserva áreas uniformes', () => {
    const w = 5, h = 5
    const cinza = new Uint8ClampedArray(w * h).fill(200)
    cinza[12] = 0
    const r = filtroMediana3(cinza, w, h)
    expect(r[12]).toBe(200)
    expect([...r].every((v) => v === 200)).toBe(true)
  })
  it('preserva uma borda vertical', () => {
    const w = 6, h = 3
    const cinza = new Uint8ClampedArray(w * h).map((_, i) => (i % w < 3 ? 0 : 255))
    expect([...filtroMediana3(cinza, w, h)]).toEqual([...cinza])
  })
})
