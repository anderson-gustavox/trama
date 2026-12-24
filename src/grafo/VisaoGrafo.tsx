import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ForceGraph2D, { type ForceGraphMethods, type LinkObject, type NodeObject } from 'react-force-graph-2d'
import type { DadosGrafo, LinhaGrafo, NoGrafo } from './dados'

type No = NodeObject<NoGrafo>
type Linha = LinkObject<NoGrafo, LinhaGrafo>

export interface PropsVisaoGrafo {
  dados: DadosGrafo
  /** prefers-reduced-motion: calcula o layout antes e não anima. */
  reduzirMovimento: boolean
  onAbrir: (no: NoGrafo) => void
}

const raio = (n: NoGrafo) => (n.tipo === 'nota' ? 3.2 : 5) + Math.min(5, Math.sqrt(n.grau) * 1.1)
const idDe = (x: unknown) => (typeof x === 'object' && x ? (x as No).id : x) as string

/** Tamanho do elemento (o canvas precisa de largura/altura em px). */
function useTamanho<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [tam, setTam] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => {
      const r = e!.contentRect
      setTam({ w: Math.round(r.width), h: Math.round(r.height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, tam] as const
}

/** Canvas do grafo (carregado sob demanda: a biblioteca é pesada). */
export default function VisaoGrafo({ dados, reduzirMovimento, onAbrir }: PropsVisaoGrafo) {
  const [ref, { w, h }] = useTamanho<HTMLDivElement>()
  const grafo = useRef<ForceGraphMethods<No, Linha> | undefined>(undefined)
  const [selecionado, setSelecionado] = useState<NoGrafo | null>(null)
  const ajustado = useRef(false)
  const parado = useRef(false)

  // A biblioteca muta os objetos (x, y, vx...): passa cópias para não sujar o estado.
  const graphData = useMemo(() => ({
    nodes: dados.nodes.map((n) => ({ ...n })) as No[],
    links: dados.links.map((l) => ({ ...l })) as Linha[],
  }), [dados])

  useEffect(() => { ajustado.current = false; parado.current = false; setSelecionado(null) }, [graphData])

  const muitos = graphData.nodes.length > 250

  // Vizinhos do selecionado (destaque)
  const vizinhos = useMemo(() => {
    const s = new Set<string>()
    if (!selecionado) return s
    for (const l of graphData.links) {
      const a = idDe(l.source), b = idDe(l.target)
      if (a === selecionado.id) s.add(b)
      if (b === selecionado.id) s.add(a)
    }
    return s
  }, [selecionado, graphData])

  useEffect(() => {
    if (import.meta.env.VITE_E2E === '1') {
      // Só no build de teste: posições na tela e estado da simulação
      ;(globalThis as Record<string, unknown>).__grafoE2E = {
        linhas: graphData.links.length,
        parado: () => parado.current,
        nos: () => graphData.nodes.map((n) => {
          const p = grafo.current?.graph2ScreenCoords(n.x ?? 0, n.y ?? 0)
          return { id: n.id, ref: n.ref, tipo: n.tipo, x: p?.x ?? 0, y: p?.y ?? 0 }
        }),
      }
    }
  }, [graphData])

  const desenharNo = useCallback((n: No, ctx: CanvasRenderingContext2D, escala: number) => {
    const r = raio(n)
    const x = n.x ?? 0, y = n.y ?? 0
    const ativo = !selecionado || selecionado.id === n.id || vizinhos.has(n.id)
    ctx.globalAlpha = ativo ? 1 : 0.25
    // brilho barato: círculo maior translúcido (sem shadowBlur, que pesa).
    // Em grafos grandes vistos de longe o brilho não aparece: pula e economiza metade do desenho.
    if (!muitos || escala > 1.2) {
      ctx.fillStyle = `${n.cor}33`
      ctx.beginPath(); ctx.arc(x, y, r * 2.2, 0, Math.PI * 2); ctx.fill()
    }
    ctx.fillStyle = n.cor
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill()
    if (n.tipo !== 'nota') { // âncora de livro/capítulo: anel
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1 / escala
      ctx.beginPath(); ctx.arc(x, y, r + 1.5, 0, Math.PI * 2); ctx.stroke()
    }
    if (selecionado?.id === n.id) {
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2 / escala
      ctx.beginPath(); ctx.arc(x, y, r + 3, 0, Math.PI * 2); ctx.stroke()
    }
    // rótulos só com zoom (ou no selecionado), para não pesar nem poluir
    if (escala > 2.6 || selecionado?.id === n.id) {
      const fonte = 11 / escala
      ctx.font = `${fonte}px Inter, system-ui, sans-serif`
      ctx.textAlign = 'center'; ctx.textBaseline = 'top'
      ctx.fillStyle = 'rgba(245,245,247,0.92)'
      const texto = n.rotulo.length > 40 ? `${n.rotulo.slice(0, 39)}…` : n.rotulo
      ctx.fillText(texto, x, y + r + 3 / escala)
    }
    ctx.globalAlpha = 1
  }, [selecionado, vizinhos, muitos])

  const areaToque = useCallback((n: No, cor: string, ctx: CanvasRenderingContext2D, escala: number) => {
    ctx.fillStyle = cor
    // alvo de toque de ~22 px de raio na tela, mesmo com zoom pequeno
    ctx.beginPath(); ctx.arc(n.x ?? 0, n.y ?? 0, Math.max(raio(n) * 1.6, 22 / escala), 0, Math.PI * 2); ctx.fill()
  }, [])

  const corLinha = useCallback((l: Linha) => {
    if (!selecionado) return 'rgba(255,255,255,0.16)'
    return idDe(l.source) === selecionado.id || idDe(l.target) === selecionado.id ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.05)'
  }, [selecionado])

  const tocar = useCallback((n: No) => {
    if (selecionado?.id === n.id) { onAbrir(n); return }
    setSelecionado(n)
    // centraliza o ponto para o cartão de prévia não cobri-lo
    grafo.current?.centerAt(n.x, n.y, reduzirMovimento ? 0 : 300)
  }, [selecionado, onAbrir, reduzirMovimento])

  return (
    <div ref={ref} className="relative size-full overflow-hidden rounded-g bg-[radial-gradient(120%_90%_at_50%_0%,#1a1830_0%,#07070b_70%)]">
      <p className="sr-only" aria-live="polite">
        {`Grafo com ${dados.nodes.length} pontos e ${dados.links.length} ligações. Toque num ponto para ver a prévia; toque de novo para abrir.`}
      </p>
      {w > 0 && h > 0 && (
        <ForceGraph2D<NoGrafo, LinhaGrafo>
          ref={grafo}
          width={w}
          height={h}
          graphData={graphData}
          backgroundColor="rgba(0,0,0,0)"
          nodeId="id"
          nodeLabel={() => ''}
          nodeCanvasObjectMode={() => 'replace'}
          nodeCanvasObject={desenharNo}
          nodePointerAreaPaint={areaToque}
          linkColor={corLinha}
          linkWidth={0.6}
          enableNodeDrag={!reduzirMovimento}
          warmupTicks={reduzirMovimento ? 160 : 20}
          cooldownTicks={reduzirMovimento ? 0 : Infinity}
          cooldownTime={reduzirMovimento ? 0 : 6000}
          d3VelocityDecay={0.35}
          onEngineStop={() => {
            parado.current = true
            if (!ajustado.current) { ajustado.current = true; grafo.current?.zoomToFit(reduzirMovimento ? 0 : 400, 40) }
          }}
          onNodeClick={tocar}
          onBackgroundClick={() => setSelecionado(null)}
          minZoom={0.2}
          maxZoom={12}
        />
      )}

      {selecionado && (
        <div className="absolute inset-x-3 bottom-3 md:left-auto md:right-4 md:bottom-4 md:w-96 vidro rounded-m p-4 flex flex-col gap-2" role="dialog" aria-label="Prévia da nota">
          <div className="flex items-center gap-2 text-sm text-texto-suave">
            <span aria-hidden className="size-2.5 rounded-full shrink-0" style={{ background: selecionado.cor }} />
            <span className="truncate">{selecionado.livroTitulo}{selecionado.pagina != null && ` · p. ${selecionado.pagina}`}</span>
          </div>
          <p className="line-clamp-4 text-texto">
            {selecionado.tipo === 'nota' ? selecionado.rotulo : selecionado.tipo === 'livro' ? 'Livro inteiro' : selecionado.rotulo}
          </p>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => setSelecionado(null)} className="min-h-toque px-4 rounded-full text-texto-suave hover:text-texto">Fechar</button>
            <button type="button" onClick={() => onAbrir(selecionado)} className="min-h-toque px-5 rounded-full bg-destaque-forte text-white font-semibold">
              {selecionado.tipo === 'nota' ? 'Abrir nota' : 'Abrir livro'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
