import { useSessao } from './sessao'

/** ID do usuário logado (as rotas protegidas garantem que existe). */
export function useUserId(): string {
  const { sessao } = useSessao()
  if (!sessao) throw new Error('useUserId usado fora de rota protegida')
  return sessao.user.id
}
