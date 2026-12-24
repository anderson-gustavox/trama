import { useEffect, useId, useReducer, useRef, useState, type FormEvent } from 'react'
import { useSessao } from './sessao'
import {
  emailValido, estadoInicialOtp, limparCodigo, mensagemErroOtp, reduzirOtp, segundosParaReenviar, TAMANHO_CODIGO,
} from './otp'

const campo = 'w-full min-h-toque rounded-full bg-black/35 border border-white/20 px-5 text-texto placeholder:text-texto-suave outline-none focus:border-white'
const botaoPrincipal = 'w-full min-h-toque rounded-full bg-destaque-forte text-white font-semibold px-6 disabled:opacity-60 active:scale-[0.98] transition'
const botaoTexto = 'min-h-toque px-3 rounded-full text-texto-suave hover:text-texto underline underline-offset-4 disabled:no-underline disabled:cursor-default'

/** Entrar com código de 6 dígitos enviado por e-mail (funciona dentro do PWA instalado). */
export function FormCodigoEmail({ autoFocus = false }: { autoFocus?: boolean }) {
  const { enviarCodigo, verificarCodigo } = useSessao()
  const [estado, despachar] = useReducer(reduzirOtp, estadoInicialOtp)
  const [email, setEmail] = useState('')
  const [codigo, setCodigo] = useState('')
  const [agora, setAgora] = useState(() => Date.now())
  const ids = { email: useId(), codigo: useId(), ajuda: useId() }
  const refCodigo = useRef<HTMLInputElement>(null)

  const faltam = segundosParaReenviar(estado, agora)
  useEffect(() => {
    if (!faltam) return
    const t = setInterval(() => setAgora(Date.now()), 1000)
    return () => clearInterval(t)
  }, [faltam])

  useEffect(() => { if (estado.etapa === 'codigo') refCodigo.current?.focus() }, [estado.etapa])

  const pedir = async (destino: string) => {
    despachar({ tipo: 'enviar', email: destino })
    try {
      await enviarCodigo(destino.trim().toLowerCase())
      const t = Date.now()
      setAgora(t)
      despachar({ tipo: 'enviado', agora: t })
      setCodigo('')
    } catch (e) {
      despachar({ tipo: 'falhaEnvio', erro: mensagemErroOtp(e, 'envio') })
    }
  }

  const enviarEmail = (e: FormEvent) => {
    e.preventDefault()
    if (!emailValido(email)) {
      despachar({ tipo: 'falhaEnvio', erro: 'Digite um e-mail válido.' })
      return
    }
    void pedir(email)
  }

  const confirmar = async (valor = codigo) => {
    if (valor.length !== TAMANHO_CODIGO || estado.etapa === 'verificando') return
    despachar({ tipo: 'verificar' })
    try {
      await verificarCodigo(estado.email, valor)
      // sucesso: a sessão abre e a tela de login sai sozinha
    } catch (e) {
      despachar({ tipo: 'falhaVerificacao', erro: mensagemErroOtp(e, 'verificacao') })
    }
  }

  const erro = estado.erro && <p role="alert" className="text-sm text-perigo text-left">{estado.erro}</p>

  if (estado.etapa === 'email' || (estado.etapa === 'enviando' && !estado.reenviarApos)) {
    const enviando = estado.etapa === 'enviando'
    return (
      <form onSubmit={enviarEmail} className="flex flex-col gap-3 text-left" noValidate>
        <label htmlFor={ids.email} className="text-sm font-medium text-texto-suave">Seu e-mail</label>
        <input id={ids.email} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
          autoFocus={autoFocus} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@exemplo.com"
          className={campo} disabled={enviando} aria-describedby={ids.ajuda} />
        <p id={ids.ajuda} className="text-xs text-texto-suave">Enviamos um código de 6 dígitos. Não precisa de senha.</p>
        {erro}
        <button type="submit" disabled={enviando} className={botaoPrincipal}>
          {enviando ? 'Enviando código…' : 'Enviar código'}
        </button>
      </form>
    )
  }

  const verificando = estado.etapa === 'verificando'
  const reenviando = estado.etapa === 'enviando'
  return (
    <form onSubmit={(e) => { e.preventDefault(); void confirmar() }} className="flex flex-col gap-3 text-left">
      <p className="text-sm text-texto" role="status">
        Enviamos um código para <strong className="break-all">{estado.email}</strong>. Confira também o spam.
      </p>
      <label htmlFor={ids.codigo} className="text-sm font-medium text-texto-suave">Código de 6 dígitos</label>
      <input id={ids.codigo} ref={refCodigo} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*"
        maxLength={TAMANHO_CODIGO + 2} value={codigo} disabled={verificando} placeholder="000000"
        onChange={(e) => {
          const v = limparCodigo(e.target.value)
          setCodigo(v)
          if (v.length === TAMANHO_CODIGO) void confirmar(v) // preenchimento automático / colar
        }}
        className={`${campo} text-center text-2xl tracking-[0.5em] font-semibold tabular-nums`} />
      {erro}
      <button type="submit" disabled={verificando || codigo.length !== TAMANHO_CODIGO} className={botaoPrincipal}>
        {verificando ? 'Confirmando…' : 'Entrar'}
      </button>
      <div className="flex flex-wrap justify-between gap-1 -mx-3">
        <button type="button" className={botaoTexto} onClick={() => { setCodigo(''); despachar({ tipo: 'trocarEmail' }) }}>
          Trocar e-mail
        </button>
        <button type="button" className={botaoTexto} disabled={faltam > 0 || reenviando || verificando} onClick={() => void pedir(estado.email)}>
          {reenviando ? 'Reenviando…' : faltam > 0 ? `Reenviar em ${faltam} s` : 'Reenviar código'}
        </button>
      </div>
    </form>
  )
}
