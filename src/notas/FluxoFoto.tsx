import { useCallback, useEffect, useRef, useState } from 'react'
import Cropper, { type Area } from 'react-easy-crop'
import type { Nota } from '../dados/tipos'
import { extrairTexto, type ProgressoOcr } from '../ocr/extrairTexto'
import type { ModoBinarizacao } from '../ocr/preProcessamento'
import { FormularioNota } from './FormularioNota'
import { recortarImagem } from './imagem'
import { estaOffline, MENSAGENS, mensagemDeErro } from '../app/erros'

type Etapa = 'capturar' | 'recortar' | 'lendo' | 'revisar'

// Proporções fixas do react-easy-crop. "Inteira" usa a proporção da própria foto (já girada).
const PROPORCOES = [
  { rotulo: 'Inteira', valor: 0 },
  { rotulo: 'Linhas', valor: 3 / 1 },
  { rotulo: 'Parágrafo', valor: 3 / 2 },
  { rotulo: 'Página', valor: 3 / 4 },
]

const NOMES_ETAPA: Record<ProgressoOcr['etapa'], string> = {
  'preparando': 'Preparando a imagem…',
  'carregando-motor': 'Carregando o leitor de texto…',
  'carregando-idioma': 'Carregando o português (só na primeira vez)…',
  'reconhecendo': 'Lendo o texto…',
}

const botaoClaro = 'min-h-toque px-5 rounded-full bg-white text-black font-semibold flex items-center justify-center gap-2'
const botaoVidro = 'vidro min-h-toque min-w-toque px-4 rounded-full font-semibold flex items-center justify-center gap-2'

export function FluxoFoto({ bookId, onSalvo, onCancelar }: { bookId: string; onSalvo: (n: Nota) => void; onCancelar: () => void }) {
  const [etapa, setEtapa] = useState<Etapa>('capturar')
  const [foto, setFoto] = useState<File | null>(null)
  const [urlFoto, setUrlFoto] = useState<string | null>(null)
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [giro, setGiro] = useState(0) // múltiplos de 90
  const [ajuste, setAjuste] = useState(0) // endireitar: -20 a 20 graus
  const rotacao = giro + ajuste
  const [proporcao, setProporcao] = useState(0)
  const [proporcaoFoto, setProporcaoFoto] = useState(3 / 4)
  const area = useRef<Area | null>(null)
  const [recorte, setRecorte] = useState<Blob | null>(null)
  const [progresso, setProgresso] = useState<ProgressoOcr | null>(null)
  const [texto, setTexto] = useState('')
  const [confianca, setConfianca] = useState<number | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [modo, setModo] = useState<ModoBinarizacao | 'auto'>('auto')

  useEffect(() => () => { if (urlFoto) URL.revokeObjectURL(urlFoto) }, [urlFoto])

  const escolher = (e: React.ChangeEvent<HTMLInputElement>) => {
    const arquivo = e.target.files?.[0]
    e.target.value = ''
    if (!arquivo) return
    setFoto(arquivo)
    setUrlFoto(URL.createObjectURL(arquivo))
    setCrop({ x: 0, y: 0 }); setZoom(1); setGiro(0); setAjuste(0); setErro(null)
    setEtapa('recortar')
  }

  const ler = useCallback(async (imagem: Blob, binarizacao: ModoBinarizacao | 'auto') => {
    setEtapa('lendo')
    setErro(null)
    setProgresso({ etapa: 'preparando', progresso: 0 })
    try {
      const r = await extrairTexto(imagem, { binarizacao, onProgresso: setProgresso })
      setTexto(r.texto)
      setConfianca(r.confianca)
      if (!r.texto) setErro('Não encontrei texto. Você pode digitar o trecho ou tentar outro recorte.')
    } catch (e) {
      console.error(e)
      setErro(estaOffline() ? MENSAGENS.ocrSemInternet : mensagemDeErro(e, MENSAGENS.ocrFalhou))
      setConfianca(null)
    }
    setEtapa('revisar')
  }, [])

  const confirmarRecorte = async () => {
    if (!foto) return
    try {
      const blob = await recortarImagem(foto, area.current, rotacao)
      setRecorte(blob)
      await ler(blob, modo)
    } catch {
      setErro('Não foi possível recortar a foto.')
      setEtapa('recortar')
    }
  }

  const reprocessar = () => {
    if (!recorte) return
    const proximo: ModoBinarizacao = modo === 'nenhuma' ? 'adaptativa' : 'nenhuma'
    setModo(proximo)
    void ler(recorte, proximo)
  }

  if (etapa === 'capturar') {
    return (
      <section className="vidro rounded-g p-6 md:p-10 flex flex-col items-center text-center gap-5">
        <p className="text-lg font-semibold">Fotografe o trecho que você destacou</p>
        <p className="text-texto-suave max-w-md">Enquadre a página com boa luz. Depois você recorta só o trecho e revisa o texto antes de salvar.</p>
        <p className="text-sm text-texto-suave max-w-md">Na primeira leitura o app baixa o leitor de texto em português (cerca de 6 MB). Depois ele fica guardado e funciona sem internet.</p>
        <div className="flex flex-wrap gap-3 justify-center">
          <label className={`${botaoClaro} cursor-pointer`}>
            <span aria-hidden>📷</span> Tirar foto
            <input type="file" accept="image/*" capture="environment" onChange={escolher} className="sr-only" />
          </label>
          <label className={`${botaoVidro} cursor-pointer`}>
            Escolher da galeria
            <input type="file" accept="image/*" onChange={escolher} className="sr-only" />
          </label>
        </div>
        <button type="button" onClick={onCancelar} className="min-h-toque px-4 text-texto-suave hover:text-texto">Cancelar</button>
      </section>
    )
  }

  if (etapa === 'recortar' && urlFoto) {
    return (
      <section className="flex flex-col gap-4" aria-label="Recortar o trecho">
        <div className="relative w-full h-[50dvh] md:h-[62vh] rounded-g overflow-hidden bg-black">
          <Cropper image={urlFoto} crop={crop} zoom={zoom} rotation={rotacao} aspect={proporcao || (giro % 180 ? 1 / proporcaoFoto : proporcaoFoto)} minZoom={1} maxZoom={6}
            onCropChange={setCrop} onZoomChange={setZoom}
            onMediaLoaded={(m) => setProporcaoFoto(m.naturalWidth / m.naturalHeight)}
            onRotationChange={(r) => setAjuste(Math.max(-20, Math.min(20, r - giro)))}
            onCropComplete={(_, px) => { area.current = px }} showGrid restrictPosition />
        </div>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Formato do recorte">
          {PROPORCOES.map((p) => (
            <button key={p.rotulo} type="button" onClick={() => setProporcao(p.valor)} aria-pressed={proporcao === p.valor}
              className={`min-h-toque px-4 rounded-full text-sm font-semibold ${proporcao === p.valor ? 'bg-white text-black' : 'vidro'}`}>
              {p.rotulo}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setGiro((g) => (g + 270) % 360)} aria-label="Girar para a esquerda" className={botaoVidro}>↺</button>
          <button type="button" onClick={() => setGiro((g) => (g + 90) % 360)} aria-label="Girar para a direita" className={botaoVidro}>↻</button>
          <label className="flex flex-1 items-center gap-3 text-sm text-texto-suave ml-2">
          Zoom
          <input type="range" min={1} max={6} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))}
            className="flex-1 h-11 accent-[var(--cor-destaque)]" />
          </label>
        </div>
        <label className="flex items-center gap-3 text-sm text-texto-suave">
          Endireitar
          <input type="range" min={-20} max={20} step={0.5} value={ajuste}
            onChange={(e) => setAjuste(Number(e.target.value))}
            className="flex-1 h-11 accent-[var(--cor-destaque)]" />
        </label>

        {erro && <p role="alert" className="text-perigo">{erro}</p>}

        <div className="flex gap-3 justify-end">
          <button type="button" onClick={() => setEtapa('capturar')} className={botaoVidro}>Outra foto</button>
          <button type="button" onClick={confirmarRecorte} className="min-h-toque px-6 rounded-full bg-destaque-forte text-white font-semibold">
            Extrair texto
          </button>
        </div>
      </section>
    )
  }

  if (etapa === 'lendo') {
    const pct = Math.round((progresso?.progresso ?? 0) * 100)
    return (
      <section className="vidro rounded-g p-8 flex flex-col gap-4" aria-live="polite" aria-busy="true">
        <p className="font-semibold">{progresso ? NOMES_ETAPA[progresso.etapa] : 'Preparando…'}</p>
        <div className="h-2 rounded-full bg-white/10 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <div className="h-full bg-gradient-to-r from-destaque to-destaque-2 transition-[width]" style={{ width: `${pct}%` }} />
        </div>
        <p className="text-sm text-texto-suave">O texto é lido no seu aparelho; a foto não é enviada para ninguém.</p>
      </section>
    )
  }

  return (
    <FormularioNota
      bookId={bookId}
      trechoInicial={texto}
      foto={recorte}
      onSalvo={onSalvo}
      onCancelar={onCancelar}
      acimaDoTrecho={
        <div className="flex flex-col gap-1 text-sm">
          {erro ? <p role="alert" className="text-perigo">{erro}</p> : (
            <p className="text-texto-suave">
              <strong className="text-texto">Revise e corrija o texto.</strong>
              {confianca != null && ` Confiança da leitura: ${confianca}%.`}
            </p>
          )}
          <div className="flex flex-wrap gap-x-1 -ml-3">
            <button type="button" onClick={reprocessar} className="min-h-toque px-3 rounded-full text-texto-suave hover:text-texto underline underline-offset-4">
              Ler de novo {modo === 'nenhuma' ? 'com filtro de sombra' : 'sem filtro de sombra'}
            </button>
            <button type="button" onClick={() => setEtapa('recortar')} className="min-h-toque px-3 rounded-full text-texto-suave hover:text-texto underline underline-offset-4">
              Recortar de novo
            </button>
          </div>
        </div>
      }
    />
  )
}
