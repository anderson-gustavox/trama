/**
 * Login por código enviado por e-mail (OTP de 6 dígitos): plano B para o PWA
 * instalado no iPhone, onde o redirecionamento do Google pode abrir o Safari.
 * Máquina de estados pura (testável) + tradução de erros do Supabase Auth.
 */

export const ESPERA_REENVIO_MS = 60_000 // o Supabase aceita um pedido por minuto
export const TAMANHO_CODIGO = 6

export type EtapaOtp = 'email' | 'enviando' | 'codigo' | 'verificando'

export interface EstadoOtp {
  etapa: EtapaOtp
  email: string
  erro: string | null
  /** Momento (ms) a partir do qual pode reenviar. */
  reenviarApos: number
}

export type AcaoOtp =
  | { tipo: 'enviar'; email: string }
  | { tipo: 'enviado'; agora: number }
  | { tipo: 'falhaEnvio'; erro: string }
  | { tipo: 'verificar' }
  | { tipo: 'falhaVerificacao'; erro: string }
  | { tipo: 'trocarEmail' }

export const estadoInicialOtp: EstadoOtp = { etapa: 'email', email: '', erro: null, reenviarApos: 0 }

export function reduzirOtp(e: EstadoOtp, a: AcaoOtp): EstadoOtp {
  switch (a.tipo) {
    case 'enviar':
      // reenviar sai da etapa do código; a primeira vez sai da etapa do e-mail
      return { ...e, etapa: 'enviando', email: a.email.trim().toLowerCase(), erro: null }
    case 'enviado':
      return { ...e, etapa: 'codigo', erro: null, reenviarApos: a.agora + ESPERA_REENVIO_MS }
    case 'falhaEnvio':
      // se já havia código enviado (reenvio), continua na etapa do código
      return { ...e, etapa: e.reenviarApos ? 'codigo' : 'email', erro: a.erro }
    case 'verificar':
      return { ...e, etapa: 'verificando', erro: null }
    case 'falhaVerificacao':
      return { ...e, etapa: 'codigo', erro: a.erro }
    case 'trocarEmail':
      return { ...estadoInicialOtp, email: e.email }
  }
}

/** Segundos que faltam para poder reenviar (0 = já pode). */
export function segundosParaReenviar(e: EstadoOtp, agora: number): number {
  return Math.max(0, Math.ceil((e.reenviarApos - agora) / 1000))
}

export function emailValido(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())
}

/** Só dígitos, no máximo 6 (aceita colar "123 456" ou "123-456"). */
export function limparCodigo(texto: string): string {
  return texto.replace(/\D/g, '').slice(0, TAMANHO_CODIGO)
}

interface ErroAuth { message?: string; code?: string; status?: number; name?: string }

/** Mensagem em pt-BR para um erro do Supabase Auth (ou de rede). */
export function mensagemErroOtp(erro: unknown, fase: 'envio' | 'verificacao', online = typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true): string {
  const e = (erro ?? {}) as ErroAuth
  const texto = `${e.code ?? ''} ${e.message ?? ''}`.toLowerCase()
  if (!online || e.name === 'AuthRetryableFetchError' || /failed to fetch|network|load failed/.test(texto)) {
    return 'Sem internet. Confira a conexão e tente de novo.'
  }
  if (e.status === 429 || /rate.?limit|over_email_send|security purposes/.test(texto)) {
    return 'Muitos pedidos em pouco tempo. Espere um minuto e tente de novo.'
  }
  if (/not.?authorized/.test(texto)) {
    return 'Este e-mail não pode receber o código. O servidor de e-mail do projeto ainda não foi configurado para outros endereços.'
  }
  if (/email_address_invalid|invalid.*email|email.*invalid/.test(texto)) {
    return 'Esse e-mail não parece válido.'
  }
  if (fase === 'verificacao' && (/otp_expired|expired|invalid|token/.test(texto) || e.status === 403 || e.status === 401)) {
    return 'Código inválido ou expirado. Confira os 6 dígitos ou peça um novo.'
  }
  return fase === 'envio'
    ? 'Não foi possível enviar o código. Tente de novo em instantes.'
    : 'Não foi possível confirmar o código. Tente de novo.'
}

/** App instalado e aberto pela tela inicial do iPhone/iPad (onde o OAuth pode escapar para o Safari). */
export function ehIosInstalado(
  nav: { userAgent: string; maxTouchPoints?: number; standalone?: boolean } = navigator as never,
  standaloneMedia = typeof matchMedia !== 'undefined' && matchMedia('(display-mode: standalone)').matches,
): boolean {
  const ios = /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && (nav.maxTouchPoints ?? 0) > 1)
  return ios && (nav.standalone === true || standaloneMedia)
}
