import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { db } from '../dados/db'

/**
 * Modo desenvolvimento: entra sem conta, com um usuário fixo e local. Os dados ficam só neste
 * aparelho e a sincronização fica desligada. Ligado em `npm run dev` e, em produção, só se o
 * build tiver VITE_LOGIN_DEV=1 (variável do repositório no GitHub). Para desligar, apague a variável.
 */
export const MODO_DEV_HABILITADO = import.meta.env.DEV || import.meta.env.VITE_LOGIN_DEV === '1'
export const ID_USUARIO_DEV = '00000000-0000-4000-8000-00000000de00'
const CHAVE_DEV = 'trama:sessao-dev'

function criarSessaoDev(): Session {
  const agora = new Date().toISOString()
  return {
    access_token: 'modo-dev',
    refresh_token: 'modo-dev',
    token_type: 'bearer',
    expires_in: 60 * 60 * 24 * 365,
    expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 365,
    user: {
      id: ID_USUARIO_DEV,
      aud: 'authenticated',
      role: 'authenticated',
      email: 'dev@modo-local',
      app_metadata: { provider: 'dev' },
      user_metadata: { full_name: 'Modo desenvolvimento' },
      created_at: agora,
    },
  }
}

function sessaoDevGuardada(): Session | null {
  try {
    return MODO_DEV_HABILITADO && localStorage.getItem(CHAVE_DEV) === '1' ? criarSessaoDev() : null
  } catch {
    return null
  }
}

interface EstadoSessao {
  sessao: Session | null
  carregando: boolean
  entrarComGoogle: () => Promise<void>
  /** Envia o código de 6 dígitos por e-mail (cria a conta se não existir). Lança o erro do Supabase. */
  enviarCodigo: (email: string) => Promise<void>
  /** Confirma o código; em caso de sucesso a sessão é aberta (onAuthStateChange). */
  verificarCodigo: (email: string, codigo: string) => Promise<void>
  sair: () => Promise<void>
  /** Sessão local de desenvolvimento ativa (sem conta e sem sincronização). */
  modoDev: boolean
  entrarModoDev: () => Promise<void>
}

const Contexto = createContext<EstadoSessao | null>(null)

export function ProvedorSessao({ children }: { children: ReactNode }) {
  const [sessaoDev, setSessaoDev] = useState<Session | null>(sessaoDevGuardada)
  const [sessaoReal, setSessao] = useState<Session | null>(null)
  const [carregando, setCarregando] = useState(Boolean(supabase) && !sessaoDev)
  const sessao = sessaoDev ?? sessaoReal

  useEffect(() => {
    if (!supabase || sessaoDev) return
    supabase.auth.getSession().then(({ data }) => {
      setSessao(data.session)
      setCarregando(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_evento, s) => setSessao(s))
    return () => data.subscription.unsubscribe()
  }, [sessaoDev])

  const entrarModoDev = async () => {
    if (!MODO_DEV_HABILITADO) return
    // Marca o banco local como do usuário dev: se depois entrar com uma conta real,
    // a sincronização apaga estes dados em vez de tentar enviá-los (ver src/sync/index.ts).
    await db.meta.put({ chave: 'usuario_local', valor: ID_USUARIO_DEV })
    localStorage.setItem(CHAVE_DEV, '1')
    setSessaoDev(criarSessaoDev())
  }

  const entrarComGoogle = async () => {
    if (!supabase) return
    // Redirect (não popup): popup falha em PWA instalado no iOS
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + import.meta.env.BASE_URL },
    })
    if (error) throw error
  }

  const enviarCodigo = async (email: string) => {
    if (!supabase) throw new Error('Supabase não configurado')
    const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })
    if (error) throw error
  }

  const verificarCodigo = async (email: string, codigo: string) => {
    if (!supabase) throw new Error('Supabase não configurado')
    const { data, error } = await supabase.auth.verifyOtp({ email, token: codigo, type: 'email' })
    if (error) throw error
    if (data.session) setSessao(data.session)
  }

  const sair = async () => {
    if (sessaoDev) {
      localStorage.removeItem(CHAVE_DEV)
      setSessaoDev(null)
      return
    }
    await supabase?.auth.signOut()
  }

  return (
    <Contexto.Provider value={{ sessao, carregando, entrarComGoogle, enviarCodigo, verificarCodigo, sair, modoDev: Boolean(sessaoDev), entrarModoDev }}>
      {children}
    </Contexto.Provider>
  )
}

export function useSessao(): EstadoSessao {
  const ctx = useContext(Contexto)
  if (!ctx) throw new Error('useSessao precisa estar dentro de <ProvedorSessao>')
  return ctx
}
