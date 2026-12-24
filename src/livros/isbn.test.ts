import { describe, expect, it } from 'vitest'
import { erroIsbn, isbn10Valido, isbn13Valido, normalizarIsbn } from './isbn'

describe('ISBN', () => {
  it('valida ISBN-13 com dígito verificador', () => {
    expect(isbn13Valido('9788535914849')).toBe(true)
    expect(isbn13Valido('9788535914848')).toBe(false)
  })
  it('valida ISBN-10, inclusive com X', () => {
    expect(isbn10Valido('8535914846')).toBe(true)
    expect(isbn10Valido('080442957X')).toBe(true)
    expect(isbn10Valido('0804429570')).toBe(false)
  })
  it('normaliza com hífens e converte entre formatos', () => {
    expect(normalizarIsbn('978-85-359-1484-9')).toEqual({ isbn10: '8535914846', isbn13: '9788535914849' })
    expect(normalizarIsbn('080442957x')).toEqual({ isbn10: '080442957X', isbn13: '9780804429573' })
  })
  it('ISBN 979 não tem ISBN-10', () => {
    expect(normalizarIsbn('9791032305690')?.isbn10).toBeNull()
  })
  it('mensagens de erro', () => {
    expect(erroIsbn('')).toBeNull()
    expect(erroIsbn('123')).toMatch(/10 ou 13/)
    expect(erroIsbn('9788535914848')).toMatch(/não confere/)
  })
})
