/**
 * Extração de texto (OCR). Interface única: `extrairTexto(imagem, opcoes)`.
 * O motor atual é o tesseract.js, carregado sob demanda (import dinâmico) e servido
 * pelo próprio site (public/tesseract/), para funcionar offline e sem CDN.
 * Para trocar de motor (ex.: nuvem), implemente `MotorOcr` e chame `definirMotor`.
 */
import { posProcessar } from './posProcessamento'
import { prepararImagem, type ModoBinarizacao } from './preProcessamento'

export interface ResultadoOcr {
  texto: string
  /** 0–100 */
  confianca: number
}

export interface ProgressoOcr {
  etapa: 'preparando' | 'carregando-motor' | 'carregando-idioma' | 'reconhecendo'
  /** 0–1 dentro da etapa */
  progresso: number
}

export interface OpcoesOcr {
  /** Graus (múltiplo de 90) aplicados depois da correção EXIF. */
  rotacao?: number
  /**
   * Padrão: 'auto' = binarização adaptativa (melhor com sombra e página curva) e, se a
   * confiança ficar abaixo de LIMITE_CONFIANCA, tenta só com tons de cinza e fica com o melhor.
   * 'nenhuma' mantém só tons de cinza, filtro de ruído e contraste.
   */
  binarizacao?: ModoBinarizacao | 'auto'
  /** Padrão: true. false envia a imagem como veio (útil para testes). */
  preProcessar?: boolean
  onProgresso?: (p: ProgressoOcr) => void
}

export interface MotorOcr {
  reconhecer(imagem: HTMLCanvasElement | Blob, onProgresso?: OpcoesOcr['onProgresso']): Promise<ResultadoOcr>
  encerrar?(): Promise<void>
}

let motorAtual: MotorOcr | null = null

/** Troca o motor (ex.: mock nos testes ou serviço em nuvem). */
export function definirMotor(motor: MotorOcr | null) {
  motorAtual = motor
}

/** Abaixo disso, o modo 'auto' tenta a segunda estratégia de pré-processamento. */
export const LIMITE_CONFIANCA = 75

export async function extrairTexto(imagem: Blob, opcoes: OpcoesOcr = {}): Promise<ResultadoOcr> {
  const { onProgresso, preProcessar = true, binarizacao = 'auto' } = opcoes
  const motor = motorAtual ?? (motorAtual = motorTesseract())

  const tentar = async (modo: ModoBinarizacao): Promise<ResultadoOcr> => {
    onProgresso?.({ etapa: 'preparando', progresso: 0 })
    const entrada = preProcessar ? await prepararImagem(imagem, { rotacao: opcoes.rotacao, binarizacao: modo }) : imagem
    onProgresso?.({ etapa: 'preparando', progresso: 1 })
    const bruto = await motor.reconhecer(entrada, onProgresso)
    return { texto: posProcessar(bruto.texto), confianca: Math.round(bruto.confianca) }
  }

  if (binarizacao !== 'auto' || !preProcessar) return tentar(binarizacao === 'auto' ? 'adaptativa' : binarizacao)
  const primeiro = await tentar('adaptativa')
  if (primeiro.confianca >= LIMITE_CONFIANCA && primeiro.texto) return primeiro
  const segundo = await tentar('nenhuma')
  return segundo.confianca > primeiro.confianca ? segundo : primeiro
}

/** Libera a memória do worker (o próximo `extrairTexto` recarrega). */
export async function encerrarOcr() {
  await motorAtual?.encerrar?.()
  motorAtual = null
}

/** URLs dos arquivos do motor, todos no próprio site. Úteis também para o cache do service worker. */
export function caminhosTesseract(base = import.meta.env.BASE_URL) {
  const raiz = new URL(`${base}tesseract/`, globalThis.location?.href ?? 'http://localhost/').href
  return { workerPath: `${raiz}worker.min.js`, corePath: `${raiz}core`, langPath: `${raiz}lang` }
}

const ETAPAS: Record<string, ProgressoOcr['etapa']> = {
  'loading tesseract core': 'carregando-motor',
  'initializing tesseract': 'carregando-motor',
  'loading language traineddata': 'carregando-idioma',
  'loading language traineddata (from cache)': 'carregando-idioma',
  'initializing api': 'carregando-idioma',
  'recognizing text': 'reconhecendo',
}

function motorTesseract(): MotorOcr {
  let ouvinte: OpcoesOcr['onProgresso']
  let worker: Promise<import('tesseract.js').Worker> | null = null

  const obterWorker = () => {
    worker ??= import('tesseract.js').then(async (mod) => {
      const Tesseract = (mod as unknown as { default?: typeof mod }).default ?? mod
      try {
        return await Tesseract.createWorker('por', Tesseract.OEM.LSTM_ONLY, {
          ...caminhosTesseract(),
          workerBlobURL: false,
          gzip: true,
          // O idioma fica no IndexedDB depois do primeiro uso (cacheMethod padrão = 'write')
          logger: (m) => {
            const etapa = ETAPAS[m.status]
            if (etapa) ouvinte?.({ etapa, progresso: m.progress })
          },
        })
      } catch (e) {
        worker = null
        throw e
      }
    })
    return worker
  }

  return {
    async reconhecer(imagem, onProgresso) {
      ouvinte = onProgresso
      const w = await obterWorker()
      const { data } = await w.recognize(imagem, { rotateAuto: true })
      ouvinte?.({ etapa: 'reconhecendo', progresso: 1 })
      return { texto: data.text ?? '', confianca: data.confidence ?? 0 }
    },
    async encerrar() {
      const w = await worker
      worker = null
      await w?.terminate()
    },
  }
}
