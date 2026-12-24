import { describe, expect, it } from 'vitest'
import { deveReduzirEfeitos } from './efeitos'

describe('deveReduzirEfeitos', () => {
  it('mantém efeitos em aparelho forte', () => {
    expect(deveReduzirEfeitos({ nucleos: 8, memoriaGb: 8 })).toBe(false)
  })
  it('reduz com pouca memória', () => {
    expect(deveReduzirEfeitos({ nucleos: 8, memoriaGb: 2 })).toBe(true)
  })
  it('reduz com poucos núcleos', () => {
    expect(deveReduzirEfeitos({ nucleos: 2 })).toBe(true)
  })
  it('reduz com economia de dados', () => {
    expect(deveReduzirEfeitos({ nucleos: 8, economiaDados: true })).toBe(true)
  })
  it('sem informação (ex.: Safari), mantém efeitos', () => {
    expect(deveReduzirEfeitos({})).toBe(false)
  })
})
