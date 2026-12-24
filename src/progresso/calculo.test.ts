import { describe, expect, it } from 'vitest'
import type { RegistroLeitura } from '../dados/tipos'
import { calcularProgresso } from './calculo'

let n = 0
function reg(data: string, ini: number, fim: number, deleted_at: string | null = null): RegistroLeitura {
  return {
    id: String(++n), user_id: 'u', created_at: '', updated_at: '', deleted_at,
    book_id: 'b', data, pagina_inicial: ini, pagina_final: fim,
  }
}
const livro = { total_paginas: 300, iniciado_em: null }

describe('calcularProgresso', () => {
  it('sem registros: sem média nem previsão', () => {
    const p = calcularProgresso(livro, [], '2026-12-24')
    expect(p).toMatchObject({ paginaAtual: 0, restantes: 300, mediaDiaria: null, previsao: null })
  })

  it('janela de 14 dias conta dias sem leitura', () => {
    // começou há 30 dias; nos últimos 14 leu 140 páginas → 10/dia
    const regs = [reg('2026-11-24', 0, 60), reg('2026-12-15', 60, 130), reg('2026-12-24', 130, 200)]
    const p = calcularProgresso(livro, regs, '2026-12-24')
    expect(p.janelaDias).toBe(14)
    expect(p.mediaDiaria).toBe(10)
    expect(p.restantes).toBe(100)
    expect(p.diasParaTerminar).toBe(10)
    expect(p.previsao).toBe('2027-01-03')
  })

  it('livro iniciado há menos de 14 dias usa os dias desde o início', () => {
    const regs = [reg('2026-12-20', 0, 50)] // 5 dias (20..24), 50 pág → 10/dia
    const p = calcularProgresso(livro, regs, '2026-12-24')
    expect(p.janelaDias).toBe(5)
    expect(p.mediaDiaria).toBe(10)
    expect(p.diasParaTerminar).toBe(25)
  })

  it('iniciado_em anterior ao primeiro registro alarga a janela', () => {
    const p = calcularProgresso({ total_paginas: 300, iniciado_em: '2026-12-15' }, [reg('2026-12-24', 0, 100)], '2026-12-24')
    expect(p.janelaDias).toBe(10)
    expect(p.mediaDiaria).toBe(10)
  })

  it('nada lido na janela: sem previsão', () => {
    const p = calcularProgresso(livro, [reg('2026-10-01', 0, 100)], '2026-12-24')
    expect(p.paginaAtual).toBe(100)
    expect(p.previsao).toBeNull()
  })

  it('sem total de páginas: sem previsão nem percentual', () => {
    const p = calcularProgresso({ total_paginas: null, iniciado_em: null }, [reg('2026-12-24', 0, 10)], '2026-12-24')
    expect(p.percentual).toBeNull()
    expect(p.previsao).toBeNull()
  })

  it('ignora registros excluídos', () => {
    const p = calcularProgresso(livro, [reg('2026-12-24', 0, 250, '2026-12-24T00:00:00Z'), reg('2026-12-24', 0, 30)], '2026-12-24')
    expect(p.paginaAtual).toBe(30)
  })

  it('dois aparelhos registrando offline a partir da mesma página não contam em dobro', () => {
    const celular = { ...reg('2026-12-24', 0, 50), created_at: '2026-12-24T10:00:00Z' }
    const pc = { ...reg('2026-12-24', 0, 30), created_at: '2026-12-24T11:00:00Z' }
    const p = calcularProgresso(livro, [pc, celular], '2026-12-24')
    expect(p.paginaAtual).toBe(50)
    expect(p.mediaDiaria).toBe(50) // e não 80
  })

  it('livro terminado: restantes 0 e sem previsão', () => {
    const p = calcularProgresso(livro, [reg('2026-12-24', 0, 300)], '2026-12-24')
    expect(p.percentual).toBe(100)
    expect(p.previsao).toBeNull()
  })
})
