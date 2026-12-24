import { useEffect, type ReactNode } from 'react'
import { useSessao } from '../auth/sessao'
import { iniciarSync } from '../sync'

/** Liga a sincronização enquanto o usuário está logado (no modo desenvolvimento, fica desligada). */
export function SyncAtivo({ userId, children }: { userId: string; children: ReactNode }) {
  const { modoDev } = useSessao()
  useEffect(() => (modoDev ? undefined : iniciarSync(userId)), [userId, modoDev])
  return <>{children}</>
}
