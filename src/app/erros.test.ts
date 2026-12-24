import { describe, expect, it } from 'vitest'
import { ehBancoIndisponivel, ehCameraNegada, ehErroDeCarregamento, ehErroDeCota, MENSAGENS, mensagemDeErro } from './erros'

const dom = (name: string, message = '') => Object.assign(new Error(message), { name })

describe('erros', () => {
  it('reconhece cota excedida, inclusive embrulhada pelo Dexie', () => {
    expect(ehErroDeCota(dom('QuotaExceededError'))).toBe(true)
    expect(ehErroDeCota({ name: 'AbortError', inner: dom('QuotaExceededError') })).toBe(true)
    expect(mensagemDeErro({ name: 'AbortError', inner: dom('QuotaExceededError') })).toBe(MENSAGENS.cota)
  })
  it('reconhece IndexedDB indisponível', () => {
    expect(ehBancoIndisponivel(dom('MissingAPIError', 'IndexedDB API missing'))).toBe(true)
    expect(ehBancoIndisponivel({ name: 'OpenFailedError', inner: dom('InvalidStateError') })).toBe(true)
    expect(mensagemDeErro(dom('OpenFailedError'))).toBe(MENSAGENS.bancoIndisponivel)
  })
  it('reconhece falha ao carregar parte do app', () => {
    expect(ehErroDeCarregamento(new TypeError('Failed to fetch dynamically imported module: /x.js'))).toBe(true)
  })
  it('reconhece câmera negada', () => {
    expect(ehCameraNegada(dom('NotAllowedError'))).toBe(true)
    expect(ehCameraNegada(dom('NotFoundError'))).toBe(false)
  })
  it('usa a mensagem padrão nos outros casos', () => {
    expect(mensagemDeErro(new Error('x'), 'padrão')).toBe('padrão')
  })
})
