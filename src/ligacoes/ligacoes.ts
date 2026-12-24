import { excluir, salvar, type BancoTrama } from '../dados/db'
import type { Capitulo, LigacaoNota, Livro, Nota } from '../dados/tipos'
import { nomeDoCapitulo } from '../notas/agrupar'
import { markdownParaTextoPuro } from '../notas/markdown'

/**
 * Ligações entre notas (Fase 4). No comentário (Markdown) elas são tokens por ID:
 *   [[nota:UUID]]  [[capitulo:UUID]]  [[livro:UUID]]
 * e a tabela note_links é derivada deles por `recalcularLigacoes`.
 */

export type TipoAlvo = 'nota' | 'capitulo' | 'livro'

export interface TokenLigacao {
  tipo: TipoAlvo
  id: string
  /** Texto do token, ex.: "[[nota:…]]" */
  bruto: string
}

const RE_TOKEN = /\[\[(nota|capitulo|livro):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]\]/gi

/** Monta o token de uma ligação. */
export function tokenLigacao(tipo: TipoAlvo, id: string): string {
  return `[[${tipo}:${id}]]`
}

/** Lê os tokens de ligação de um texto, sem repetir (na ordem em que aparecem). */
export function extrairLigacoes(markdown: string | null | undefined): TokenLigacao[] {
  const vistos = new Set<string>()
  const saida: TokenLigacao[] = []
  for (const m of (markdown ?? '').matchAll(RE_TOKEN)) {
    const tipo = m[1]!.toLowerCase() as TipoAlvo
    const id = m[2]!.toLowerCase()
    const chave = `${tipo}:${id}`
    if (vistos.has(chave)) continue
    vistos.add(chave)
    saida.push({ tipo, id, bruto: m[0] })
  }
  return saida
}

const vivo = <T extends { deleted_at: string | null }>(r: T | undefined): r is T => !!r && !r.deleted_at

type Destino = Pick<LigacaoNota, 'destino_book_id' | 'destino_chapter_id' | 'destino_note_id'>
const chaveDestino = (d: Destino) => `${d.destino_book_id}|${d.destino_chapter_id ?? ''}|${d.destino_note_id ?? ''}`

/** Resolve o livro de destino de um token (a nota ou o capítulo dão o livro). null se o alvo não existir. */
async function resolver(banco: BancoTrama, t: TokenLigacao): Promise<Destino | null> {
  if (t.tipo === 'livro') {
    const l = await banco.books.get(t.id)
    return vivo(l) ? { destino_book_id: l.id, destino_chapter_id: null, destino_note_id: null } : null
  }
  if (t.tipo === 'capitulo') {
    const c = await banco.chapters.get(t.id)
    return vivo(c) ? { destino_book_id: c.book_id, destino_chapter_id: c.id, destino_note_id: null } : null
  }
  const n = await banco.notes.get(t.id)
  return vivo(n) ? { destino_book_id: n.book_id, destino_chapter_id: null, destino_note_id: n.id } : null
}

/**
 * Sincroniza note_links da nota de origem com os tokens do comentário:
 * cria (com `salvar`) as que faltam e faz exclusão lógica das que sumiram.
 * Idempotente: rodar de novo sem mudar o texto não grava nada.
 * Nota excluída => todas as ligações que saem dela são excluídas.
 * Alvos que não existem (ainda) no aparelho e ligações para a própria nota são ignorados.
 */
export async function recalcularLigacoes(
  banco: BancoTrama,
  userId: string,
  nota: Pick<Nota, 'id' | 'comentario' | 'deleted_at'>,
): Promise<{ criadas: number; removidas: number }> {
  const desejadas = new Map<string, Destino>()
  if (!nota.deleted_at) {
    for (const t of extrairLigacoes(nota.comentario)) {
      if (t.tipo === 'nota' && t.id === nota.id) continue
      const d = await resolver(banco, t)
      if (d) desejadas.set(chaveDestino(d), d)
    }
  }

  const existentes = (await banco.note_links.where('origem_note_id').equals(nota.id).toArray()).filter((l) => !l.deleted_at)
  const mantidas = new Set<string>()
  let removidas = 0
  for (const l of existentes) {
    const k = chaveDestino(l)
    if (desejadas.has(k) && !mantidas.has(k)) { mantidas.add(k); continue }
    await excluir(banco, 'note_links', l.id) // sumiu do texto (ou é repetida)
    removidas++
  }

  let criadas = 0
  for (const [k, d] of desejadas) {
    if (mantidas.has(k)) continue
    await salvar(banco, 'note_links', userId, { origem_note_id: nota.id, ...d })
    criadas++
  }
  return { criadas, removidas }
}

// ------------------------------------------------------------------ autocomplete
export interface AlvoBusca {
  tipo: TipoAlvo
  id: string
  /** Livro do alvo (para livro, o próprio id). */
  livroId: string
  /** Texto principal da sugestão. */
  rotulo: string
  /** Texto secundário (autor, capítulo, página...). */
  detalhe: string
  /** Token pronto para inserir no Markdown. */
  token: string
}

/** Minúsculas e sem acentos, para comparar. */
export function normalizarBusca(s: string | null | undefined): string {
  return (s ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
}

const LIMITE = 30

function resumo(texto: string, max = 80): string {
  const t = texto.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

/** Texto curto que identifica uma nota (trecho, senão comentário). */
export function resumoDaNota(n: Pick<Nota, 'trecho' | 'comentario' | 'pagina'>): string {
  const base = n.trecho?.trim() || markdownParaTextoPuro(n.comentario).replace(RE_TOKEN, '').trim()
  return base ? resumo(base) : n.pagina != null ? `Nota da p. ${n.pagina}` : 'Nota sem texto'
}

/**
 * Sugestões do `[[`. Sem `livroId`: livros (todos, inclusive o atual), com os que
 * começam pelo termo primeiro. Com `livroId`: o livro inteiro, os capítulos e as
 * notas desse livro que combinam com o termo.
 */
export async function buscarAlvos(banco: BancoTrama, termo: string, livroId?: string): Promise<AlvoBusca[]> {
  const q = normalizarBusca(termo)

  if (!livroId) {
    const livros = (await banco.books.toArray()).filter((l) => !l.deleted_at)
    return livros
      .map((l) => {
        const titulo = normalizarBusca(l.titulo)
        const autores = normalizarBusca(l.autores.join(' '))
        const pos = !q ? 0 : titulo.startsWith(q) ? 0 : titulo.includes(q) ? 1 : autores.includes(q) ? 2 : -1
        return { l, pos }
      })
      .filter((x) => x.pos >= 0)
      .sort((a, b) => a.pos - b.pos || a.l.titulo.localeCompare(b.l.titulo, 'pt-BR'))
      .slice(0, LIMITE)
      .map(({ l }) => ({
        tipo: 'livro' as const, id: l.id, livroId: l.id, rotulo: l.titulo,
        detalhe: l.autores.join(', '), token: tokenLigacao('livro', l.id),
      }))
  }

  const livro = await banco.books.get(livroId)
  if (!vivo(livro)) return []
  const [capitulos, notas] = await Promise.all([
    banco.chapters.where('book_id').equals(livroId).toArray(),
    banco.notes.where('book_id').equals(livroId).toArray(),
  ])
  const capsVivos = capitulos.filter((c) => !c.deleted_at)
  const nomeCap = new Map(capsVivos.map((c) => [c.id, nomeDoCapitulo(c)]))

  const saida: AlvoBusca[] = []
  if (!q || normalizarBusca(livro.titulo).includes(q) || 'livro inteiro'.includes(q)) {
    saida.push({ tipo: 'livro', id: livro.id, livroId, rotulo: 'Livro inteiro', detalhe: livro.titulo, token: tokenLigacao('livro', livro.id) })
  }
  for (const c of capsVivos.sort((a, b) => (a.ordem ?? 1e9) - (b.ordem ?? 1e9))) {
    const nome = nomeCap.get(c.id)!
    if (q && !normalizarBusca(nome).includes(q)) continue
    saida.push({ tipo: 'capitulo', id: c.id, livroId, rotulo: nome, detalhe: livro.titulo, token: tokenLigacao('capitulo', c.id) })
  }
  for (const n of notas) {
    if (n.deleted_at) continue
    if (q && !normalizarBusca(`${n.trecho ?? ''} ${markdownParaTextoPuro(n.comentario)}`).includes(q)) continue
    const detalhe = [n.chapter_id ? nomeCap.get(n.chapter_id) : null, n.pagina != null ? `p. ${n.pagina}` : null].filter(Boolean).join(' · ')
    saida.push({ tipo: 'nota', id: n.id, livroId, rotulo: resumoDaNota(n), detalhe: detalhe || livro.titulo, token: tokenLigacao('nota', n.id) })
  }
  return saida.slice(0, LIMITE)
}

/**
 * Título atual do alvo de um token ("[[nota:…]]" ou "nota:…"), para o editor e a exportação.
 * Livro: título. Capítulo: "Livro › Capítulo". Nota: "Livro › resumo". null se não existir.
 */
export async function rotuloDoAlvo(banco: BancoTrama, token: string | TokenLigacao): Promise<string | null> {
  const t = typeof token === 'string'
    ? extrairLigacoes(token.startsWith('[[') ? token : `[[${token}]]`)[0]
    : token
  if (!t) return null
  const tituloLivro = async (id: string) => {
    const l: Livro | undefined = await banco.books.get(id)
    return l ? l.titulo : null
  }
  if (t.tipo === 'livro') return tituloLivro(t.id)
  if (t.tipo === 'capitulo') {
    const c: Capitulo | undefined = await banco.chapters.get(t.id)
    if (!c) return null
    const l = await tituloLivro(c.book_id)
    return l ? `${l} › ${nomeDoCapitulo(c)}` : nomeDoCapitulo(c)
  }
  const n: Nota | undefined = await banco.notes.get(t.id)
  if (!n) return null
  const l = await tituloLivro(n.book_id)
  return l ? `${l} › ${resumoDaNota(n)}` : resumoDaNota(n)
}

/** Troca cada token pelo rótulo atual: "[[Livro › trecho]]" (exportação em Markdown). */
export async function substituirTokensPorRotulos(banco: BancoTrama, markdown: string): Promise<string> {
  let saida = markdown
  for (const t of extrairLigacoes(markdown)) {
    const r = (await rotuloDoAlvo(banco, t)) ?? 'ligação removida'
    saida = saida.split(t.bruto).join(`[[${r}]]`)
  }
  return saida
}
