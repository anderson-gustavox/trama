/**
 * Busca de dados e capas de livros direto do navegador (sem chaves), reaproveitando a lógica do
 * projeto anterior (Painel-Leitura/js/capas.js):
 *  - Capa: Amazon (pelo ISBN-10) → Google Livros → Open Library.
 *  - Dados: Google Livros → Open Library → BrasilAPI, consultados juntos; cada um completa o que falta.
 *  - Google recusou por cota (429/403): pausa 6 h.
 */
import { isbn13Para10, normalizarIsbn } from '../isbn'
import { criarFila, gravarCache, lerCache } from './cache'

export interface ResultadoLivro {
  isbn10: string | null
  isbn13: string | null
  titulo: string
  autores: string[]
  editora: string | null
  paginas: number | null
  capaUrl: string | null
  ano: string | null
  fonte: 'google' | 'openlibrary' | 'brasilapi'
}

const filaCapa = criarFila(8)
const filaInfo = criarFila(6)

async function json<T>(url: string, sinal?: AbortSignal): Promise<T | null> {
  try {
    const r = await fetch(url, { signal: sinal })
    return r.ok ? ((await r.json()) as T) : null
  } catch {
    return null
  }
}

// ---------- Google Livros ----------
interface GoogleVolume {
  volumeInfo?: {
    title?: string
    subtitle?: string
    authors?: string[]
    publisher?: string
    publishedDate?: string
    pageCount?: number
    industryIdentifiers?: Array<{ type: string; identifier: string }>
    imageLinks?: { thumbnail?: string; smallThumbnail?: string }
  }
}

const CHAVE_GOOGLE_OFF = 'trama:googleOff'
function googleDesligado(): boolean {
  try { return Number(localStorage.getItem(CHAVE_GOOGLE_OFF) ?? 0) > Date.now() } catch { return false }
}

async function google(q: string, max = 10, sinal?: AbortSignal): Promise<GoogleVolume[]> {
  if (googleDesligado()) return []
  try {
    const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=${max}&printType=books`
    const r = await fetch(url, { signal: sinal })
    if (r.status === 429 || r.status === 403) {
      try { localStorage.setItem(CHAVE_GOOGLE_OFF, String(Date.now() + 6 * 3_600_000)) } catch { /* */ }
      return []
    }
    const j = r.ok ? ((await r.json()) as { items?: GoogleVolume[] }) : null
    return j?.items ?? []
  } catch {
    return []
  }
}

function capaGoogle(v: GoogleVolume): string | null {
  const l = v.volumeInfo?.imageLinks
  const u = l?.thumbnail ?? l?.smallThumbnail
  return u ? u.replace(/^http:/, 'https:').replace('&edge=curl', '') : null
}

function deGoogle(v: GoogleVolume): ResultadoLivro | null {
  const i = v.volumeInfo
  if (!i?.title) return null
  const ids = i.industryIdentifiers ?? []
  const i13 = ids.find((x) => x.type === 'ISBN_13')?.identifier ?? null
  const i10 = ids.find((x) => x.type === 'ISBN_10')?.identifier ?? null
  return {
    isbn13: i13, isbn10: i10,
    titulo: i.subtitle ? `${i.title}: ${i.subtitle}` : i.title,
    autores: i.authors ?? [],
    editora: i.publisher ?? null,
    paginas: i.pageCount && i.pageCount > 0 ? i.pageCount : null,
    capaUrl: capaGoogle(v),
    ano: i.publishedDate?.slice(0, 4) ?? null,
    fonte: 'google',
  }
}

// ---------- Open Library ----------
interface OLLivro {
  title?: string
  subtitle?: string
  authors?: Array<{ name: string }>
  publishers?: Array<{ name: string }>
  number_of_pages?: number
  publish_date?: string
  cover?: { large?: string; medium?: string }
}

async function openLibraryIsbn(isbn: string, sinal?: AbortSignal): Promise<ResultadoLivro | null> {
  const j = await json<Record<string, OLLivro>>(
    `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&jscmd=data&format=json`, sinal)
  const l = j?.[`ISBN:${isbn}`]
  if (!l?.title) return null
  return {
    isbn13: null, isbn10: null,
    titulo: l.subtitle ? `${l.title}: ${l.subtitle}` : l.title,
    autores: (l.authors ?? []).map((a) => a.name),
    editora: l.publishers?.[0]?.name ?? null,
    paginas: l.number_of_pages ?? null,
    capaUrl: l.cover?.large ?? l.cover?.medium ?? null,
    ano: l.publish_date?.match(/\d{4}/)?.[0] ?? null,
    fonte: 'openlibrary',
  }
}

interface OLBusca {
  docs?: Array<{
    title?: string
    author_name?: string[]
    isbn?: string[]
    publisher?: string[]
    number_of_pages_median?: number
    cover_i?: number
    first_publish_year?: number
  }>
}

async function openLibraryTexto(q: string, sinal?: AbortSignal): Promise<ResultadoLivro[]> {
  const campos = 'title,author_name,isbn,publisher,number_of_pages_median,cover_i,first_publish_year'
  const j = await json<OLBusca>(
    `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&fields=${campos}&limit=10`, sinal)
  return (j?.docs ?? []).flatMap((d) => {
    if (!d.title) return []
    const isbn = (d.isbn ?? []).map((x) => normalizarIsbn(x)).find((x) => x && x.isbn13.startsWith('978'))
      ?? (d.isbn ?? []).map((x) => normalizarIsbn(x)).find(Boolean) ?? null
    return [{
      isbn13: isbn?.isbn13 ?? null, isbn10: isbn?.isbn10 ?? null,
      titulo: d.title,
      autores: d.author_name ?? [],
      editora: d.publisher?.[0] ?? null,
      paginas: d.number_of_pages_median ?? null,
      capaUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : null,
      ano: d.first_publish_year ? String(d.first_publish_year) : null,
      fonte: 'openlibrary' as const,
    }]
  })
}

// ---------- BrasilAPI ----------
interface BrasilApiIsbn {
  title?: string
  subtitle?: string | null
  authors?: string[]
  publisher?: string
  page_count?: number
  year?: number
  cover_url?: string | null
}

async function brasilApi(isbn: string, sinal?: AbortSignal): Promise<ResultadoLivro | null> {
  const j = await json<BrasilApiIsbn>(`https://brasilapi.com.br/api/isbn/v1/${isbn}`, sinal)
  if (!j?.title) return null
  return {
    isbn13: null, isbn10: null,
    titulo: j.subtitle ? `${j.title}: ${j.subtitle}` : j.title,
    autores: j.authors ?? [],
    editora: j.publisher ?? null,
    paginas: j.page_count && j.page_count > 0 ? j.page_count : null,
    capaUrl: j.cover_url ?? null,
    ano: j.year ? String(j.year) : null,
    fonte: 'brasilapi',
  }
}

// ---------- Capa ----------
/** Carrega a imagem e só aceita se tiver tamanho de capa de verdade (Amazon devolve 1x1 quando não tem). */
function testarImagem(url: string): Promise<string | null> {
  return new Promise((ok) => {
    const img = new Image()
    img.referrerPolicy = 'no-referrer'
    img.onload = () => ok(img.naturalWidth > 10 ? url : null)
    img.onerror = () => ok(null)
    img.src = url
  })
}

/** Melhor capa para o ISBN (memorizada). */
export async function buscarCapa(isbn13: string, capaConhecida?: string | null): Promise<string | null> {
  const chave = 'capa:' + isbn13
  const guardada = lerCache<string | null>(chave)
  if (guardada !== undefined) return guardada ?? capaConhecida ?? null
  const url = await filaCapa(async () => {
    const i10 = isbn13Para10(isbn13)
    return (i10 && await testarImagem(`https://images-na.ssl-images-amazon.com/images/P/${i10}.01.LZZZZZZZ.jpg`))
      || (capaConhecida && await testarImagem(capaConhecida))
      || await testarImagem(`https://covers.openlibrary.org/b/isbn/${isbn13}-L.jpg?default=false`)
  })
  gravarCache(chave, url, Boolean(url))
  return url ?? null
}

// ---------- API pública ----------
function mesclar(base: ResultadoLivro | null, ...outros: Array<ResultadoLivro | null>): ResultadoLivro | null {
  let r = base
  for (const o of outros) {
    if (!o) continue
    if (!r) { r = { ...o }; continue }
    r = {
      ...r,
      autores: r.autores.length ? r.autores : o.autores,
      editora: r.editora ?? o.editora,
      paginas: r.paginas ?? o.paginas,
      capaUrl: r.capaUrl ?? o.capaUrl,
      ano: r.ano ?? o.ano,
    }
  }
  return r
}

/** Dados do livro por ISBN (já validado). Consulta as três fontes juntas. */
export async function buscarPorIsbn(entrada: string, sinal?: AbortSignal): Promise<ResultadoLivro | null> {
  const isbn = normalizarIsbn(entrada)
  if (!isbn) return null
  const chave = 'isbn:' + isbn.isbn13
  const guardado = lerCache<ResultadoLivro | null>(chave)
  if (guardado !== undefined) return guardado

  const resultado = await filaInfo(async () => {
    const [gl, ol, br] = await Promise.all([
      google('isbn:' + isbn.isbn13, 3, sinal).then((vs) => vs.map(deGoogle).find(Boolean) ?? null),
      openLibraryIsbn(isbn.isbn13, sinal),
      brasilApi(isbn.isbn13, sinal),
    ])
    const r = mesclar(gl, ol, br)
    if (!r) return null
    const capa = await buscarCapa(isbn.isbn13, r.capaUrl)
    return { ...r, isbn13: isbn.isbn13, isbn10: isbn.isbn10, capaUrl: capa }
  })
  if (sinal?.aborted) return resultado
  gravarCache(chave, resultado, Boolean(resultado))
  return resultado
}

/** Busca por título/autor: edições do Google + obras da Open Library, sem duplicar ISBN. */
export async function buscarPorTexto(q: string, sinal?: AbortSignal): Promise<ResultadoLivro[]> {
  const termo = q.trim()
  if (termo.length < 2) return []
  const [gl, ol] = await Promise.all([
    google(termo, 20, sinal).then((vs) => vs.map(deGoogle).filter((x): x is ResultadoLivro => Boolean(x))),
    openLibraryTexto(termo, sinal),
  ])
  const vistos = new Set<string>()
  const saida: ResultadoLivro[] = []
  for (const r of [...gl, ...ol]) {
    const n = r.isbn13 ? normalizarIsbn(r.isbn13) : r.isbn10 ? normalizarIsbn(r.isbn10) : null
    const chave = n?.isbn13 ?? `${r.titulo}|${r.editora}`.toLowerCase()
    if (vistos.has(chave)) continue
    vistos.add(chave)
    saida.push({ ...r, isbn13: n?.isbn13 ?? null, isbn10: n?.isbn10 ?? null })
  }
  return saida
}

/**
 * Cor da capa. A imagem de outro domínio "suja" o canvas, então usa um proxy de imagens com CORS
 * (wsrv.nl, gratuito; só recebe a URL pública da capa). Quando a função do Supabase que copia
 * a capa para o bucket estiver publicada, ela substitui este proxy.
 */
export function urlCapaComCors(url: string, largura = 64): string {
  if (url.startsWith('data:') || url.startsWith('blob:')) return url
  return `https://wsrv.nl/?url=${encodeURIComponent(url)}&w=${largura}&output=jpg`
}
