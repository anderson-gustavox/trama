/**
 * Exportação (Fase 5): JSON completo (backup) e Markdown por livro (para Obsidian e afins).
 *
 * Ligações no Markdown: wiki-links do Obsidian com alias, apontando para o arquivo do livro.
 *   nota      → [[Título do livro#^nota-1a2b3c4d|rótulo]]   (block reference)
 *   capítulo  → [[Título do livro#Capítulo 2 · Nome|rótulo]] (link para o título da seção)
 *   livro     → [[Título do livro|rótulo]]
 * Por que wiki-links e não links relativos: o Obsidian resolve [[Nome]] em qualquer pasta do
 * cofre, mostra as ligações no grafo e nos backlinks dele, e atualiza os links ao renomear
 * o arquivo. Para a nota usamos block reference (^id), que continua válida mesmo se o
 * texto da nota mudar — títulos de nota seriam frágeis e repetidos (várias notas na mesma página).
 */
import type { BancoTrama } from '../dados/db'
import type { Capitulo, Livro, Nota, NomeTabela, RegistroLeitura, Tabelas } from '../dados/tipos'
import { agruparPorCapitulo, nomeDoCapitulo } from '../notas/agrupar'
import { RE_LIGACAO } from '../notas/markdown'
import { criarZip } from './zip'

export const VERSAO_FORMATO = 1
export const TABELAS_EXPORTADAS = ['books', 'chapters', 'reading_logs', 'notes', 'note_links', 'note_conflicts'] as const satisfies readonly NomeTabela[]

type Exportado<T> = T & { excluido: boolean }

export interface ExportacaoJson {
  formato: 'trama-exportacao'
  versao: number
  exportado_em: string
  /** Quantidade por tabela (inclui excluídos). */
  contagem: Record<(typeof TABELAS_EXPORTADAS)[number], number>
  tabelas: { [N in (typeof TABELAS_EXPORTADAS)[number]]: Array<Exportado<Tabelas[N]>> }
  /** Fotos guardadas no aparelho. `base64` só quando pedido; senão a nota tem só o foto_path. */
  fotos: Array<{ path: string; tipo: string; tamanho: number; enviada: boolean; base64?: string }>
}

async function blobParaBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** Tudo o que existe no aparelho, inclusive registros excluídos (marcados com `excluido: true`). */
export async function exportarJson(banco: BancoTrama, opcoes: { incluirFotos?: boolean } = {}): Promise<ExportacaoJson> {
  const tabelas = {} as ExportacaoJson['tabelas']
  const contagem = {} as ExportacaoJson['contagem']
  for (const nome of TABELAS_EXPORTADAS) {
    const registros = (await banco.table(nome).toArray()) as Array<Tabelas[typeof nome]>
    ;(tabelas as Record<string, unknown[]>)[nome] = registros.map((r) => ({ ...r, excluido: !!r.deleted_at }))
    contagem[nome] = registros.length
  }
  const fotos: ExportacaoJson['fotos'] = []
  for (const f of await banco.fotos.toArray()) {
    fotos.push({
      path: f.path, tipo: f.blob.type, tamanho: f.blob.size, enviada: f.enviada === 1,
      ...(opcoes.incluirFotos ? { base64: await blobParaBase64(f.blob) } : {}),
    })
  }
  return { formato: 'trama-exportacao', versao: VERSAO_FORMATO, exportado_em: new Date().toISOString(), contagem, tabelas, fotos }
}

// ------------------------------------------------------------------ Markdown

/** Nome de arquivo seguro em Windows/macOS/Linux/Android e válido como wiki-link do Obsidian. */
export function nomeDeArquivoSeguro(titulo: string, max = 100): string {
  const limpo = titulo
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .slice(0, max)
    .trim()
  const reservado = /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(limpo)
  return !limpo ? 'Sem título' : reservado ? `${limpo}_` : limpo
}

/** Texto de título de seção que o Obsidian consegue referenciar ([[Arquivo#Título]]). */
function tituloDeSecao(texto: string): string {
  return texto.replace(/[#^[\]|]/g, ' ').replace(/\s+/g, ' ').trim()
}

const idBloco = (notaId: string) => `nota-${notaId.replace(/-/g, '').slice(0, 8).toLowerCase()}`

function aliasSeguro(texto: string): string {
  return texto.replace(/[[\]|]/g, ' ').replace(/\s+/g, ' ').trim()
}

function resumo(texto: string, max = 60): string {
  const t = texto.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

function yaml(valor: unknown): string {
  if (valor === null || valor === undefined || valor === '') return 'null'
  if (typeof valor === 'number' || typeof valor === 'boolean') return String(valor)
  return JSON.stringify(String(valor)) // string entre aspas duplas é YAML válido
}

interface Contexto {
  livros: Map<string, Livro>
  capitulos: Map<string, Capitulo>
  notas: Map<string, Nota>
  arquivoDoLivro: Map<string, string>
}

/** Troca `[[tipo:id]]` por wiki-links legíveis. */
export function converterLigacoes(md: string, ctx: Contexto): string {
  return md.replace(new RegExp(RE_LIGACAO.source, 'g'), (_t, tipo: string, idBruto: string) => {
    const id = idBruto.toLowerCase()
    const removida = '*(ligação removida)*'
    if (tipo === 'livro') {
      const l = ctx.livros.get(id)
      const arq = l && ctx.arquivoDoLivro.get(id)
      return arq ? `[[${arq}|${aliasSeguro(l.titulo)}]]` : removida
    }
    if (tipo === 'capitulo') {
      const c = ctx.capitulos.get(id)
      const arq = c && ctx.arquivoDoLivro.get(c.book_id)
      if (!c || !arq) return removida
      const nome = tituloDeSecao(nomeDoCapitulo(c))
      return `[[${arq}#${nome}|${aliasSeguro(`${ctx.livros.get(c.book_id)?.titulo ?? ''} › ${nome}`)}]]`
    }
    const n = ctx.notas.get(id)
    const arq = n && ctx.arquivoDoLivro.get(n.book_id)
    if (!n || !arq) return removida
    const texto = n.trecho?.trim() || (n.comentario ?? '').replace(new RegExp(RE_LIGACAO.source, 'g'), '').trim() || (n.pagina != null ? `p. ${n.pagina}` : 'nota')
    return `[[${arq}#^${idBloco(n.id)}|${aliasSeguro(`${ctx.livros.get(n.book_id)?.titulo ?? ''} › ${resumo(texto)}`)}]]`
  })
}

const STATUS: Record<Livro['status'], string> = { quero_ler: 'quero ler', lendo: 'lendo', lido: 'lido' }

export function markdownDoLivro(livro: Livro, capitulos: Capitulo[], notas: Nota[], registros: RegistroLeitura[], ctx: Contexto): string {
  const linhas: string[] = [
    '---',
    `titulo: ${yaml(livro.titulo)}`,
    `autores: [${livro.autores.map((a) => yaml(a)).join(', ')}]`,
    `editora: ${yaml(livro.editora)}`,
    `isbn_13: ${yaml(livro.isbn_13)}`,
    `isbn_10: ${yaml(livro.isbn_10)}`,
    `paginas: ${yaml(livro.total_paginas)}`,
    `status: ${yaml(STATUS[livro.status])}`,
    `iniciado_em: ${yaml(livro.iniciado_em)}`,
    `terminado_em: ${yaml(livro.terminado_em)}`,
    `capa: ${yaml(livro.capa_url?.startsWith('data:') ? null : livro.capa_url)}`,
    `trama_id: ${yaml(livro.id)}`,
    'tags: [livro, trama]',
    '---',
    '',
    `# ${livro.titulo}`,
    '',
  ]
  if (livro.autores.length) linhas.push(`*${livro.autores.join(', ')}*`, '')

  const grupos = agruparPorCapitulo(notas, capitulos)
  if (!grupos.length) linhas.push('_Nenhuma nota._', '')
  for (const { capitulo, notas: doGrupo } of grupos) {
    linhas.push(`## ${tituloDeSecao(nomeDoCapitulo(capitulo))}`, '')
    for (const n of doGrupo) {
      linhas.push(`### ${n.pagina != null ? `p. ${n.pagina}` : 'Nota'}`, '')
      const bloco = `^${idBloco(n.id)}`
      if (n.trecho?.trim()) {
        linhas.push(...n.trecho.trim().split('\n').map((l) => `> ${l}`.trimEnd()), '', bloco, '')
        if (n.comentario?.trim()) linhas.push(converterLigacoes(n.comentario.trim(), ctx), '')
      } else {
        linhas.push(converterLigacoes(n.comentario?.trim() ?? '', ctx), '', bloco, '')
      }
    }
  }

  const vivos = registros.filter((r) => !r.deleted_at).sort((a, b) => a.data.localeCompare(b.data))
  if (vivos.length) {
    linhas.push('## Registros de leitura', '', '| Data | Páginas |', '|---|---|')
    for (const r of vivos) linhas.push(`| ${r.data} | ${r.pagina_inicial ?? 0}–${r.pagina_final} |`)
    linhas.push('')
  }
  return linhas.join('\n').replace(/\n{3,}/g, '\n\n')
}

/** Um .md por livro (só registros não excluídos), num .zip "store". */
export async function exportarMarkdown(banco: BancoTrama): Promise<Uint8Array> {
  const [livros, capitulos, notas, registros] = await Promise.all([
    banco.books.toArray(), banco.chapters.toArray(), banco.notes.toArray(), banco.reading_logs.toArray(),
  ])
  const vivos = <T extends { deleted_at: string | null }>(xs: T[]) => xs.filter((x) => !x.deleted_at)
  const livrosVivos = vivos(livros).sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR', { sensitivity: 'base' }) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))

  const usados = new Map<string, number>()
  const arquivoDoLivro = new Map<string, string>()
  for (const l of livrosVivos) {
    const base = nomeDeArquivoSeguro(l.titulo)
    const chave = base.toLowerCase()
    const n = (usados.get(chave) ?? 0) + 1
    usados.set(chave, n)
    arquivoDoLivro.set(l.id.toLowerCase(), n === 1 ? base : `${base} (${n})`)
  }
  const ctx: Contexto = {
    livros: new Map(livrosVivos.map((l) => [l.id.toLowerCase(), l])),
    capitulos: new Map(vivos(capitulos).map((c) => [c.id.toLowerCase(), c])),
    notas: new Map(vivos(notas).map((n) => [n.id.toLowerCase(), n])),
    arquivoDoLivro,
  }
  const arquivos = livrosVivos.map((l) => ({
    nome: `Trama/${arquivoDoLivro.get(l.id.toLowerCase())}.md`,
    conteudo: markdownDoLivro(
      l,
      capitulos.filter((c) => c.book_id === l.id),
      notas.filter((n) => n.book_id === l.id),
      registros.filter((r) => r.book_id === l.id),
      ctx,
    ),
  }))
  return criarZip(arquivos)
}

/** Dispara o download no navegador. */
export function baixar(conteudo: Blob | Uint8Array | string, nome: string, tipo = 'application/octet-stream') {
  const blob = conteudo instanceof Blob ? conteudo : new Blob([conteudo as BlobPart], { type: tipo })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** "trama-2026-12-24" */
export function nomeComData(prefixo: string, d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${prefixo}-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
