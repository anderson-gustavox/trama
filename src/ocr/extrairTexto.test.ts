import { afterEach, describe, expect, it, vi } from 'vitest'

// Em Node não há canvas: o pré-processamento devolve um marcador com o modo usado.
vi.mock('./preProcessamento', () => ({
  prepararImagem: vi.fn(async (_img: Blob, o: { binarizacao: string }) => ({ modo: o.binarizacao })),
}))

import { definirMotor, extrairTexto, type MotorOcr } from './extrairTexto'

const motorFalso = (porModo: Record<string, { texto: string; confianca: number }>): MotorOcr & { chamadas: string[] } => {
  const chamadas: string[] = []
  return {
    chamadas,
    async reconhecer(img) {
      const modo = (img as unknown as { modo: string }).modo
      chamadas.push(modo)
      return porModo[modo]!
    },
  }
}

afterEach(() => definirMotor(null))

describe('extrairTexto', () => {
  it('aplica o pós-processamento (hífen e quebras)', async () => {
    const m = motorFalso({ adaptativa: { texto: 'conhe-\ncimento\nlivre', confianca: 90 } })
    definirMotor(m)
    expect(await extrairTexto(new Blob())).toEqual({ texto: 'conhecimento livre', confianca: 90 })
    expect(m.chamadas).toEqual(['adaptativa'])
  })
  it('auto: com confiança baixa tenta sem binarização e fica com o melhor', async () => {
    const m = motorFalso({ adaptativa: { texto: 'x#%', confianca: 40 }, nenhuma: { texto: 'bom texto', confianca: 88 } })
    definirMotor(m)
    expect((await extrairTexto(new Blob())).texto).toBe('bom texto')
    expect(m.chamadas).toEqual(['adaptativa', 'nenhuma'])
  })
  it('modo explícito não faz segunda tentativa', async () => {
    const m = motorFalso({ nenhuma: { texto: 'a', confianca: 10 } })
    definirMotor(m)
    await extrairTexto(new Blob(), { binarizacao: 'nenhuma' })
    expect(m.chamadas).toEqual(['nenhuma'])
  })
  it('repassa o progresso', async () => {
    definirMotor(motorFalso({ adaptativa: { texto: 'ok', confianca: 99 } }))
    const etapas: string[] = []
    await extrairTexto(new Blob(), { onProgresso: (p) => etapas.push(p.etapa) })
    expect(etapas).toContain('preparando')
  })
})
