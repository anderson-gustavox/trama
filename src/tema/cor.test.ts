import { describe, expect, it } from 'vitest'
import { contraste, corDeFundoLegivel, hexParaRgb, rgbParaHex } from './cor'

describe('cor', () => {
  it('converte hex ↔ rgb', () => {
    expect(hexParaRgb('#ff8000')).toEqual([255, 128, 0])
    expect(rgbParaHex([255, 128, 0])).toBe('#ff8000')
    expect(hexParaRgb('xyz')).toBeNull()
  })
  it('contraste preto/branco é 21', () => {
    expect(contraste([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 0)
  })
  it('fundo legível garante 4,5:1 com branco, até para capa amarela', () => {
    for (const cor of [[255, 230, 0], [240, 240, 240], [120, 200, 255]] as const) {
      const fundo = corDeFundoLegivel([...cor])
      expect(contraste(fundo, [255, 255, 255])).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('cor já escura fica igual', () => {
    expect(corDeFundoLegivel([20, 30, 60])).toEqual([20, 30, 60])
  })
})
