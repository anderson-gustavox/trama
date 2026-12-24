import type { Capitulo, LigacaoNota, Livro, Nota } from '../dados/tipos'
import { nomeDoCapitulo } from '../notas/agrupar'
import { resumoDaNota } from '../ligacoes/ligacoes'

/** Ponto do grafo: uma nota, ou um livro/capítulo que recebeu ligação direta. */
export interface NoGrafo {
  id: string
  tipo: 'nota' | 'livro' | 'capitulo'
  /** Id do registro (nota, livro ou capítulo). */
  ref: string
  livroId: string
  rotulo: string
  livroTitulo: string
  cor: string
  /** Quantas ligações tocam este ponto (aumenta o raio). */
  grau: number
  pagina: number | null
}

export interface LinhaGrafo { source: string; target: string }

export interface DadosGrafo { nodes: NoGrafo[]; links: LinhaGrafo[] }

export interface EntradaGrafo {
  livros: Livro[]
  capitulos: Capitulo[]
  notas: Nota[]
  ligacoes: LigacaoNota[]
}

const PALETA = ['#8b7cff', '#ff6ca8', '#4ade80', '#38bdf8', '#fbbf24', '#f472b6', '#a3e635', '#fb923c', '#22d3ee', '#c084fc']

function hashTexto(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

/**
 * Cor do livro que brilha sobre fundo escuro: a cor da capa, clareada se for escura
 * demais (luminância < 0.35); sem cor, uma da paleta (estável pelo id).
 */
export function corDoLivro(livro: Pick<Livro, 'id' | 'cor_principal'>): string {
  const hex = /^#?([0-9a-f]{6})$/i.exec(livro.cor_principal ?? '')?.[1]
  if (!hex) return PALETA[hashTexto(livro.id) % PALETA.length]!
  let [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
  if (lum < 0.35) {
    const t = Math.min(0.75, (0.45 - lum) / 0.45 + 0.2) // mistura com branco
    ;[r, g, b] = [r, g, b].map((c) => Math.round(c + (255 - c) * t)) as [number, number, number]
  }
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`
}

export interface OpcoesGrafo {
  /** Só um livro (modo "um livro"). */
  livroId?: string | null
  /** Livros escondidos pelo filtro (modo biblioteca). */
  ocultos?: ReadonlySet<string>
}

/**
 * Monta os pontos e linhas. Cada nota viva é um ponto com a cor do seu livro.
 * Ligação para nota liga as duas notas; ligação para capítulo ou livro cria um
 * ponto-âncora desse capítulo/livro (só quando alguém aponta para ele).
 * No modo "um livro", só entram notas e âncoras desse livro.
 */
export function montarGrafo(e: EntradaGrafo, op: OpcoesGrafo = {}): DadosGrafo {
  const livros = new Map(e.livros.filter((l) => !l.deleted_at).map((l) => [l.id, l]))
  const visivel = (livroId: string) =>
    livros.has(livroId) && (op.livroId ? livroId === op.livroId : !op.ocultos?.has(livroId))

  const nodes = new Map<string, NoGrafo>()
  for (const n of e.notas) {
    if (n.deleted_at || !visivel(n.book_id)) continue
    const l = livros.get(n.book_id)!
    nodes.set(n.id, {
      id: n.id, tipo: 'nota', ref: n.id, livroId: l.id, rotulo: resumoDaNota(n),
      livroTitulo: l.titulo, cor: corDoLivro(l), grau: 0, pagina: n.pagina,
    })
  }

  const capitulos = new Map(e.capitulos.filter((c) => !c.deleted_at).map((c) => [c.id, c]))
  const links: LinhaGrafo[] = []
  const vistos = new Set<string>()
  for (const lig of e.ligacoes) {
    if (lig.deleted_at) continue
    const origem = nodes.get(lig.origem_note_id)
    if (!origem) continue
    let alvo: NoGrafo | undefined
    if (lig.destino_note_id) {
      alvo = nodes.get(lig.destino_note_id)
    } else if (visivel(lig.destino_book_id)) {
      const l = livros.get(lig.destino_book_id)!
      const cap = lig.destino_chapter_id ? capitulos.get(lig.destino_chapter_id) : undefined
      if (lig.destino_chapter_id && !cap) continue
      const id = cap ? `capitulo:${cap.id}` : `livro:${l.id}`
      alvo = nodes.get(id)
      if (!alvo) {
        alvo = {
          id, tipo: cap ? 'capitulo' : 'livro', ref: cap?.id ?? l.id, livroId: l.id,
          rotulo: cap ? nomeDoCapitulo(cap) : l.titulo, livroTitulo: l.titulo, cor: corDoLivro(l), grau: 0, pagina: null,
        }
        nodes.set(id, alvo)
      }
    }
    if (!alvo || alvo.id === origem.id) continue
    const chave = `${origem.id}>${alvo.id}`
    if (vistos.has(chave)) continue
    vistos.add(chave)
    origem.grau++
    alvo.grau++
    links.push({ source: origem.id, target: alvo.id })
  }
  return { nodes: [...nodes.values()], links }
}

/** Dados sintéticos para medir desempenho (ex.: 500 notas, 800 ligações, 12 livros). */
export function gerarEntradaDeTeste(totalNotas = 500, totalLigacoes = 800, totalLivros = 12, semente = 42): EntradaGrafo {
  let s = semente
  const aleatorio = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296)
  const agora = '2026-12-24T00:00:00.000Z'
  const base = { user_id: 'teste', created_at: agora, updated_at: agora, deleted_at: null }
  const id = (prefixo: number, i: number) => `${String(prefixo).padStart(8, '0')}-0000-4000-8000-${String(i).padStart(12, '0')}`
  const livros: Livro[] = Array.from({ length: totalLivros }, (_, i) => ({
    ...base, id: id(1, i), isbn_10: null, isbn_13: null, titulo: `Livro de teste ${i + 1}`, autores: ['Autoria'],
    editora: null, total_paginas: 300, capa_url: null, cor_principal: null, status: 'lendo', iniciado_em: null, terminado_em: null,
  }))
  const notas: Nota[] = Array.from({ length: totalNotas }, (_, i) => ({
    ...base, id: id(2, i), book_id: livros[Math.floor(aleatorio() * totalLivros)]!.id, chapter_id: null,
    pagina: Math.floor(aleatorio() * 300) + 1, trecho: `Trecho de teste número ${i + 1}`, comentario: null, foto_path: null,
  }))
  const ligacoes: LigacaoNota[] = Array.from({ length: totalLigacoes }, (_, i) => {
    const origem = notas[Math.floor(aleatorio() * totalNotas)]!
    // ~70% no mesmo livro, como na vida real
    const candidatas = aleatorio() < 0.7 ? notas.filter((n) => n.book_id === origem.book_id) : notas
    const destino = candidatas[Math.floor(aleatorio() * candidatas.length)]!
    return { ...base, id: id(3, i), origem_note_id: origem.id, destino_book_id: destino.book_id, destino_chapter_id: null, destino_note_id: destino.id }
  })
  return { livros, capitulos: [], notas, ligacoes }
}
