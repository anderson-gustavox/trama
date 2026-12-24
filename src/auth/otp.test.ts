import { describe, expect, it } from 'vitest'
import {
  ehIosInstalado, emailValido, estadoInicialOtp, limparCodigo, mensagemErroOtp, reduzirOtp, segundosParaReenviar,
} from './otp'

describe('máquina de estados do código por e-mail', () => {
  it('e-mail → enviando → código → verificando → (erro) → código', () => {
    let e = reduzirOtp(estadoInicialOtp, { tipo: 'enviar', email: ' Ana@Exemplo.com ' })
    expect(e).toMatchObject({ etapa: 'enviando', email: 'ana@exemplo.com' })
    e = reduzirOtp(e, { tipo: 'enviado', agora: 1000 })
    expect(e).toMatchObject({ etapa: 'codigo', reenviarApos: 61_000 })
    expect(segundosParaReenviar(e, 1000)).toBe(60)
    expect(segundosParaReenviar(e, 60_500)).toBe(1)
    expect(segundosParaReenviar(e, 61_000)).toBe(0)
    e = reduzirOtp(e, { tipo: 'verificar' })
    expect(e.etapa).toBe('verificando')
    e = reduzirOtp(e, { tipo: 'falhaVerificacao', erro: 'x' })
    expect(e).toMatchObject({ etapa: 'codigo', erro: 'x' })
  })

  it('falha no primeiro envio volta ao e-mail; no reenvio fica no código', () => {
    let e = reduzirOtp(estadoInicialOtp, { tipo: 'enviar', email: 'a@b.co' })
    expect(reduzirOtp(e, { tipo: 'falhaEnvio', erro: 'x' }).etapa).toBe('email')
    e = reduzirOtp(reduzirOtp(e, { tipo: 'enviado', agora: 0 }), { tipo: 'enviar', email: 'a@b.co' })
    expect(reduzirOtp(e, { tipo: 'falhaEnvio', erro: 'x' }).etapa).toBe('codigo')
    expect(reduzirOtp(e, { tipo: 'trocarEmail' })).toMatchObject({ etapa: 'email', email: 'a@b.co', reenviarApos: 0 })
  })
})

describe('utilidades', () => {
  it('valida e-mail e limpa o código', () => {
    expect(emailValido('ana@exemplo.com')).toBe(true)
    expect(emailValido('ana@exemplo')).toBe(false)
    expect(limparCodigo('123 456')).toBe('123456')
    expect(limparCodigo('12-34-5678')).toBe('123456')
  })

  it('traduz os erros do Supabase', () => {
    expect(mensagemErroOtp({}, 'envio', false)).toMatch(/Sem internet/)
    expect(mensagemErroOtp({ name: 'AuthRetryableFetchError', message: 'Failed to fetch' }, 'envio')).toMatch(/Sem internet/)
    expect(mensagemErroOtp({ status: 429, code: 'over_email_send_rate_limit' }, 'envio')).toMatch(/Muitos pedidos/)
    expect(mensagemErroOtp({ status: 403, code: 'otp_expired', message: 'Token has expired or is invalid' }, 'verificacao')).toMatch(/inválido ou expirado/)
    expect(mensagemErroOtp({ status: 400, code: 'email_address_not_authorized' }, 'envio')).toMatch(/não pode receber/)
    expect(mensagemErroOtp({ status: 500, message: 'boom' }, 'envio')).toMatch(/Não foi possível enviar/)
  })

  it('detecta o app instalado no iPhone', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15'
    expect(ehIosInstalado({ userAgent: iphone, standalone: true }, false)).toBe(true)
    expect(ehIosInstalado({ userAgent: iphone, standalone: false }, true)).toBe(true)
    expect(ehIosInstalado({ userAgent: iphone, standalone: false }, false)).toBe(false) // no Safari
    expect(ehIosInstalado({ userAgent: 'Mozilla/5.0 (Linux; Android 15)' }, true)).toBe(false)
    expect(ehIosInstalado({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5, standalone: true }, false)).toBe(true) // iPad
  })
})
