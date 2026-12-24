import { useEffect, useRef, useState } from 'react'
import { normalizarIsbn } from './isbn'

interface Detector {
  detect(fonte: CanvasImageSource): Promise<Array<{ rawValue: string }>>
}

/** API nativa quando existe (Chrome Android); senão a reserva em zxing-wasm, carregada sob demanda. */
async function criarDetector(): Promise<Detector> {
  const nativo = (globalThis as { BarcodeDetector?: { new (o: object): Detector; getSupportedFormats(): Promise<string[]> } }).BarcodeDetector
  if (nativo) {
    try {
      const formatos = await nativo.getSupportedFormats()
      if (formatos.includes('ean_13')) return new nativo({ formats: ['ean_13'] })
    } catch { /* cai na reserva */ }
  }
  const { BarcodeDetector } = await import('barcode-detector/ponyfill')
  return new BarcodeDetector({ formats: ['ean_13'] })
}

interface Props {
  aoLer: (isbn13: string) => void
}

export function LeitorCodigo({ aoLer }: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [pronto, setPronto] = useState(false)
  const aoLerRef = useRef(aoLer)
  aoLerRef.current = aoLer

  useEffect(() => {
    let parar = false
    let stream: MediaStream | null = null
    let timer = 0

    ;(async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setErro('Este navegador não permite usar a câmera. Digite o ISBN.')
          return
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        })
        if (parar || !video.current) return
        video.current.srcObject = stream
        await video.current.play()
        const detector = await criarDetector()
        setPronto(true)

        const ler = async () => {
          if (parar || !video.current) return
          try {
            if (video.current.readyState >= 2) {
              const codigos = await detector.detect(video.current)
              for (const c of codigos) {
                const isbn = normalizarIsbn(c.rawValue)
                if (isbn) {
                  navigator.vibrate?.(60)
                  parar = true
                  aoLerRef.current(isbn.isbn13)
                  return
                }
              }
            }
          } catch { /* quadro ruim: tenta de novo */ }
          timer = window.setTimeout(ler, 200)
        }
        ler()
      } catch (e) {
        const nome = (e as DOMException)?.name
        setErro(nome === 'NotAllowedError'
          ? 'Permissão da câmera negada. Libere nas configurações do navegador ou digite o ISBN.'
          : 'Não foi possível abrir a câmera. Digite o ISBN.')
      }
    })()

    return () => {
      parar = true
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  if (erro) return <p role="alert" className="vidro rounded-m p-4 text-sm">{erro}</p>

  return (
    <div className="relative overflow-hidden rounded-g bg-black aspect-[3/4] max-h-[60dvh] mx-auto w-full">
      <video ref={video} playsInline muted className="absolute inset-0 size-full object-cover" />
      <div aria-hidden className="absolute inset-x-8 top-1/2 -translate-y-1/2 h-28 rounded-m border-2 border-white/80 shadow-[0_0_0_9999px_rgb(0_0_0/0.45)]" />
      <p className="absolute bottom-4 inset-x-0 text-center text-sm font-medium" role="status">
        {pronto ? 'Aponte para o código de barras do livro' : 'Abrindo a câmera…'}
      </p>
    </div>
  )
}
