import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'

interface EstadoSessao {
  sessao: Session | null
  carregando: boolean
  entrarComGoogle: () => Promise<void>
  sair: () => Promise<void>
}

const Contexto = createContext<EstadoSessao | null>(null)

export function ProvedorSessao({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Session | null>(null)
  const [carregando, setCarregando] = useState(Boolean(supabase))

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => {
      setSessao(data.session)
      setCarregando(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_evento, s) => setSessao(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const entrarComGoogle = async () => {
    if (!supabase) return
    // Redirect (não popup): popup falha em PWA instalado no iOS
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + import.meta.env.BASE_URL },
    })
    if (error) throw error
  }

  const sair = async () => {
    await supabase?.auth.signOut()
  }

  return (
    <Contexto.Provider value={{ sessao, carregando, entrarComGoogle, sair }}>
      {children}
    </Contexto.Provider>
  )
}

export function useSessao(): EstadoSessao {
  const ctx = useContext(Contexto)
  if (!ctx) throw new Error('useSessao precisa estar dentro de <ProvedorSessao>')
  return ctx
}
