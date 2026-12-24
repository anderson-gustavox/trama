import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buscarPorIsbn, buscarPorTexto } from './fontes'

// localStorage e Image mínimos para o ambiente node
class ArmazenamentoFalso {
  private m = new Map<string, string>()
  getItem(k: string) { return this.m.get(k) ?? null }
  setItem(k: string, v: string) { this.m.set(k, v) }
  removeItem(k: string) { this.m.delete(k) }
  clear() { this.m.clear() }
}
let imagensValidas = new Set<string>()
class ImagemFalsa {
  naturalWidth = 0
  referrerPolicy = ''
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  set src(u: string) {
    queueMicrotask(() => {
      if ([...imagensValidas].some((v) => u.includes(v))) { this.naturalWidth = 300; this.onload?.() }
      else if (u.includes('amazon')) { this.naturalWidth = 1; this.onload?.() } // Amazon: 1x1 quando não tem
      else this.onerror?.()
    })
  }
}

function resposta(corpo: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(corpo), { status }))
}

beforeEach(() => {
  vi.stubGlobal('localStorage', new ArmazenamentoFalso())
  vi.stubGlobal('Image', ImagemFalsa)
  imagensValidas = new Set()
})
afterEach(() => vi.unstubAllGlobals())

describe('buscarPorIsbn', () => {
  it('mescla as fontes: Google primeiro, os outros completam', async () => {
    imagensValidas.add('images-na.ssl-images-amazon.com/images/P/8535914846')
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.includes('googleapis')) return resposta({ items: [{ volumeInfo: { title: 'Dom Casmurro', authors: ['Machado de Assis'] } }] })
      if (url.includes('openlibrary')) return resposta({ 'ISBN:9788535914849': { title: 'Dom Casmurro', number_of_pages: 256, publishers: [{ name: 'OL Editora' }] } })
      if (url.includes('brasilapi')) return resposta({ title: 'Dom Casmurro', publisher: 'Penguin', page_count: 300 })
      return resposta({}, 404)
    }))
    const r = await buscarPorIsbn('978-85-359-1484-9')
    expect(r).toMatchObject({
      titulo: 'Dom Casmurro', autores: ['Machado de Assis'], editora: 'OL Editora', paginas: 256,
      isbn13: '9788535914849', isbn10: '8535914846',
    })
    expect(r?.capaUrl).toContain('amazon')
  })

  it('Amazon sem capa (1x1) cai para a Open Library', async () => {
    imagensValidas.add('covers.openlibrary.org/b/isbn/9788535914849')
    vi.stubGlobal('fetch', vi.fn((url: string) =>
      url.includes('brasilapi') ? resposta({ title: 'Livro BR' }) : resposta({}, 404)))
    const r = await buscarPorIsbn('9788535914849')
    expect(r?.titulo).toBe('Livro BR')
    expect(r?.capaUrl).toContain('covers.openlibrary.org')
  })

  it('Google com cota estourada é pausado', async () => {
    const f = vi.fn((url: string) => url.includes('googleapis') ? resposta({}, 429) : resposta({}, 404))
    vi.stubGlobal('fetch', f)
    await buscarPorIsbn('9788535914849')
    await buscarPorIsbn('8535914846' /* mesmo livro, mas cache "não achou" */)
    await buscarPorIsbn('9780804429573')
    expect(f.mock.calls.filter(([u]) => String(u).includes('googleapis'))).toHaveLength(1)
  })

  it('ISBN inválido não consulta nada', async () => {
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    expect(await buscarPorIsbn('123')).toBeNull()
    expect(f).not.toHaveBeenCalled()
  })
})

describe('buscarPorTexto', () => {
  it('junta Google e Open Library sem repetir ISBN', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.includes('googleapis')) return resposta({ items: [
        { volumeInfo: { title: 'A', industryIdentifiers: [{ type: 'ISBN_13', identifier: '9788535914849' }], pageCount: 200 } },
      ] })
      return resposta({ docs: [
        { title: 'A (OL)', isbn: ['8535914846'] },
        { title: 'B', isbn: ['9780804429573'], cover_i: 42 },
      ] })
    }))
    const r = await buscarPorTexto('machado')
    expect(r.map((x) => x.titulo)).toEqual(['A', 'B'])
    expect(r[1]?.capaUrl).toContain('/b/id/42-L.jpg')
  })
})
