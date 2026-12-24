import { useState } from 'react'
import { FormCodigoEmail } from './FormCodigoEmail'
import { ehIosInstalado } from './otp'
import { MODO_DEV_HABILITADO, useSessao } from './sessao'
import { supabaseConfigurado } from './supabase'

export function TelaLogin() {
  const { entrarComGoogle, entrarModoDev } = useSessao()
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  // No app instalado do iPhone o Google pode abrir o Safari e a sessão não voltar: código em destaque
  const [iosInstalado] = useState(() => ehIosInstalado())
  const [mostrarCodigo, setMostrarCodigo] = useState(false)

  const entrar = async () => {
    setErro(null)
    setEnviando(true)
    try {
      await entrarComGoogle()
    } catch {
      setErro('Não foi possível entrar com o Google. Verifique a conexão e tente de novo.')
      setEnviando(false)
    }
  }

  const google = <BotaoGoogle onClick={entrar} enviando={enviando} />

  return (
    <main className="fundo-ambiente min-h-full flex items-center justify-center area-segura">
      <section className="vidro rounded-g w-full max-w-sm p-8 text-center">
        <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="mx-auto mb-6 size-20 rounded-m" />
        <h1 className="titulo-grande mb-2">Trama</h1>
        <p className="text-texto-suave mb-8">Suas leituras e destaques, conectados.</p>

        {!supabaseConfigurado ? (
          <p className="text-sm text-texto text-left rounded-p p-4 bg-black/30 border border-white/10">
            Configure <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> no arquivo{' '}
            <code>.env</code> (veja <code>.env.example</code>) e reinicie o servidor.
          </p>
        ) : iosInstalado ? (
          <div className="flex flex-col gap-5">
            <FormCodigoEmail />
            <Divisor />
            <div className="flex flex-col gap-2">
              {google}
              <p className="text-xs text-texto-suave">
                No iPhone, o Google pode abrir o Safari. Se a sessão não voltar para o app, use o código por e-mail.
              </p>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {google}
            <Divisor />
            {mostrarCodigo ? <FormCodigoEmail autoFocus /> : (
              <button type="button" onClick={() => setMostrarCodigo(true)}
                className="w-full min-h-toque rounded-full border border-white/25 text-texto font-semibold px-6 hover:bg-white/10 transition">
                Entrar com código por e-mail
              </button>
            )}
          </div>
        )}

        {erro && <p role="alert" className="mt-4 text-sm text-perigo">{erro}</p>}

        {MODO_DEV_HABILITADO && (
          <div className="mt-6 pt-5 border-t border-white/10">
            <button type="button" onClick={() => void entrarModoDev()}
              className="w-full min-h-toque rounded-full bg-black/30 border border-dashed border-white/30 text-texto font-semibold px-6 hover:bg-white/10 transition">
              Entrar sem conta (modo desenvolvimento)
            </button>
            <p className="mt-2 text-xs text-texto-suave">Os dados ficam só neste aparelho e não sincronizam.</p>
          </div>
        )}
      </section>
    </main>
  )
}

function BotaoGoogle({ onClick, enviando }: { onClick: () => void; enviando: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={enviando}
      className="w-full min-h-toque rounded-full bg-white text-black font-semibold px-6 py-3 flex items-center justify-center gap-3 disabled:opacity-60 active:scale-[0.98] transition"
    >
      <svg aria-hidden viewBox="0 0 48 48" className="size-5">
        <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/>
        <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>
        <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/>
        <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/>
      </svg>
      {enviando ? 'Abrindo o Google…' : 'Entrar com Google'}
    </button>
  )
}

function Divisor() {
  return (
    <div className="flex items-center gap-3 text-xs text-texto-suave" aria-hidden>
      <span className="h-px flex-1 bg-white/15" /> ou <span className="h-px flex-1 bg-white/15" />
    </div>
  )
}
