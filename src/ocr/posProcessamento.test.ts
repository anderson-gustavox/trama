import { describe, expect, it } from 'vitest'
import { corrigirPontuacao, juntarHifens, normalizarQuebras, posProcessar } from './posProcessamento'

describe('juntarHifens', () => {
  it('junta palavra quebrada no fim da linha', () => {
    expect(juntarHifens('o conhe-\ncimento')).toBe('o conhecimento')
  })
  it('aceita espaços e CRLF ao redor da quebra', () => {
    expect(juntarHifens('infor- \r\n  mação')).toBe('informação')
  })
  it('aceita hífen suave e acentos', () => {
    expect(juntarHifens('coração\u00AD\nzinho e ação-\nções')).toBe('coraçãozinho e açãoções')
  })
  it('não junta quando a próxima linha começa com maiúscula', () => {
    expect(juntarHifens('Rio-\nGrande')).toBe('Rio-\nGrande')
  })
  it('não mexe em travessão de diálogo nem hífen no meio da linha', () => {
    expect(juntarHifens('guarda-chuva\n- disse ele')).toBe('guarda-chuva\n- disse ele')
  })
})

describe('normalizarQuebras', () => {
  it('une linhas do mesmo parágrafo e preserva parágrafos', () => {
    expect(normalizarQuebras('Era uma\nvez um\n\n\nrei  sábio.\n')).toBe('Era uma vez um\n\nrei sábio.')
  })
  it('remove linhas vazias com espaços', () => {
    expect(normalizarQuebras('  a \n \n b ')).toBe('a\n\nb')
  })
})

describe('corrigirPontuacao', () => {
  it('remove espaço antes da pontuação', () => {
    expect(corrigirPontuacao('Olá , mundo !')).toBe('Olá, mundo!')
  })
})

describe('posProcessar', () => {
  it('aplica todo o pipeline', () => {
    const bruto = 'A memó-\nria é um\nlivro aberto .\n\nOutro parágrafo'
    expect(posProcessar(bruto)).toBe('A memória é um livro aberto.\n\nOutro parágrafo')
  })
})
