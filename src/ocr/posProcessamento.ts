/**
 * Pós-processamento do texto do OCR. Funções puras (testadas em posProcessamento.test.ts).
 */

/** Hífens que o OCR costuma devolver no fim da linha (hífen, hífen suave, traços parecidos). */
const HIFENS = '-\u00AD\u2010\u2011'

/**
 * Junta palavras quebradas por hífen no fim da linha: "conhe-\ncimento" → "conhecimento".
 * Mantém o hífen de palavras compostas quando a linha seguinte começa com maiúscula
 * ou quando há espaço antes do hífen (travessão de diálogo).
 */
export function juntarHifens(texto: string): string {
  const re = new RegExp(`(\\p{L})[${HIFENS}][ \\t]*\\r?\\n[ \\t]*(\\p{Ll})`, 'gu')
  return texto.replace(re, '$1$2')
}

/**
 * Normaliza quebras: linhas de um mesmo parágrafo viram uma linha só;
 * linha em branco (ou mais) separa parágrafos. Remove espaços repetidos.
 */
export function normalizarQuebras(texto: string): string {
  return texto
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\u00A0]+/g, ' ')
    .split(/\n[ \t]*\n+/)
    .map((paragrafo) =>
      paragrafo
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .join(' '),
    )
    .filter(Boolean)
    .join('\n\n')
    .trim()
}

/** Corrige vícios comuns do OCR sem mudar palavras. */
export function corrigirPontuacao(texto: string): string {
  return texto
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/ +([,.;:!?])/g, '$1')
    .replace(/([«(\[]) +/g, '$1')
    .replace(/ +([»)\]])/g, '$1')
}

/** Pipeline completo aplicado à saída do motor. */
export function posProcessar(texto: string): string {
  return corrigirPontuacao(normalizarQuebras(juntarHifens(texto)))
}
