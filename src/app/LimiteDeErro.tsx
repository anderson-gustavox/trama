import { Component, useEffect, useRef, useState, type ErrorInfo, type ReactNode } from 'react'
import { useLocation, useNavigate, useRouteError } from 'react-router'
import { db } from '../dados/db'
import { ehBancoIndisponivel, ehErroDeCarregamento, ehErroDeCota, MENSAGENS, mensagemDeErro } from './erros'

function TelaDeErro({ erro, aoTentar }: { erro: unknown; aoTentar: () => void }) {
  const navegar = useNavigate()
  const titulo = useRef<HTMLHeadingElement>(null)
  useEffect(() => { titulo.current?.focus() }, [])
  const voltar = () => {
    if (window.history.length > 1) navegar(-1)
    else navegar('/', { replace: true })
  }
  return (
    <div role="alert" className="px-5 pt-[calc(env(safe-area-inset-top)+32px)] md:px-10 md:pt-16 max-w-xl">
      <section className="vidro rounded-g p-6 md:p-8 flex flex-col gap-4">
        <h1 ref={titulo} tabIndex={-1} className="text-2xl font-bold outline-none">Algo deu errado</h1>
        <p className="text-texto-suave">{mensagemDeErro(erro, 'Esta tela encontrou um problema. Seus dados continuam guardados.')}</p>
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={aoTentar}
            className="min-h-toque px-5 rounded-full bg-destaque-forte text-white font-semibold">Tentar de novo</button>
          <button type="button" onClick={voltar}
            className="min-h-toque px-5 rounded-full border border-white/20 hover:bg-white/5">Voltar</button>
        </div>
      </section>
    </div>
  )
}

interface Estado { erro: unknown; temErro: boolean }

class Limite extends Component<{ children: ReactNode }, Estado> {
  state: Estado = { erro: null, temErro: false }
  static getDerivedStateFromError(erro: unknown): Estado { return { erro, temErro: true } }
  componentDidCatch(erro: unknown, info: ErrorInfo) { console.error(erro, info.componentStack) }
  tentar = () => {
    // Um import dinâmico que falhou fica em cache no React.lazy: só recarregando a página
    if (ehErroDeCarregamento(this.state.erro)) window.location.reload()
    else this.setState({ erro: null, temErro: false })
  }
  render() {
    if (this.state.temErro) return <TelaDeErro erro={this.state.erro} aoTentar={this.tentar} />
    return this.props.children
  }
}

/** Limite de erro por rota: recomeça limpo a cada troca de endereço. */
export function LimiteDeErro({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  return <Limite key={pathname}>{children}</Limite>
}

/** errorElement do roteador (erros fora das telas, como no próprio layout). */
export function ErroDeRota() {
  const erro = useRouteError()
  return <div className="fundo-ambiente min-h-dvh"><TelaDeErro erro={erro} aoTentar={() => window.location.reload()} /></div>
}

/**
 * Avisos globais: IndexedDB indisponível (janela privada) e cota de armazenamento
 * em gravações que não trataram o erro.
 */
export function AvisoArmazenamento() {
  const [aviso, setAviso] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    db.open().catch((e: unknown) => {
      console.error(e)
      if (vivo) setAviso(ehBancoIndisponivel(e) || !globalThis.indexedDB ? MENSAGENS.bancoIndisponivel : mensagemDeErro(e))
    })
    const aoRejeitar = (ev: PromiseRejectionEvent) => {
      if (ehErroDeCota(ev.reason)) setAviso(MENSAGENS.cota)
      else if (ehBancoIndisponivel(ev.reason)) setAviso(MENSAGENS.bancoIndisponivel)
    }
    window.addEventListener('unhandledrejection', aoRejeitar)
    return () => { vivo = false; window.removeEventListener('unhandledrejection', aoRejeitar) }
  }, [])

  if (!aviso) return null
  return (
    <div role="alert"
      className="vidro fixed top-[calc(env(safe-area-inset-top)+12px)] inset-x-4 md:left-auto md:w-[28rem] rounded-m p-4 z-[60] flex items-start gap-3">
      <p className="text-sm flex-1">{aviso}</p>
      <button type="button" onClick={() => setAviso(null)} aria-label="Fechar aviso"
        className="min-h-toque min-w-toque -m-2 rounded-full hover:bg-white/10">✕</button>
    </div>
  )
}
