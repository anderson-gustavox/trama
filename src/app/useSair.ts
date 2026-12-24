import { useSessao } from '../auth/sessao'
import { limparDadosLocais, useEstadoSync } from '../sync'

/** Sair da conta: avisa se há alterações não enviadas e limpa os dados locais. */
export function useSair(): () => Promise<void> {
  const { sair, modoDev } = useSessao()
  const { pendentes } = useEstadoSync()
  return async () => {
    // Modo desenvolvimento: só sai; os dados locais ficam (são apagados se entrar com conta real)
    if (modoDev) return sair()
    if (pendentes > 0 && !confirm(
      `Há ${pendentes} alteração(ões) ainda não enviada(s) para a nuvem. Se sair agora, elas serão perdidas. Sair mesmo assim?`,
    )) return
    await limparDadosLocais()
    await sair()
  }
}
