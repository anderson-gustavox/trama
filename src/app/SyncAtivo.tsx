import { useEffect, type ReactNode } from 'react'
import { iniciarSync } from '../sync'

/** Liga a sincronização enquanto o usuário está logado. */
export function SyncAtivo({ userId, children }: { userId: string; children: ReactNode }) {
  useEffect(() => iniciarSync(userId), [userId])
  return <>{children}</>
}
