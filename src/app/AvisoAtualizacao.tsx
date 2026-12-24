import { useRegisterSW } from 'virtual:pwa-register/react'

/** Avisa quando há versão nova do app (registerType: 'prompt'). */
export function AvisoAtualizacao() {
  const {
    needRefresh: [precisaAtualizar, setPrecisaAtualizar],
    updateServiceWorker,
  } = useRegisterSW()

  if (!precisaAtualizar) return null
  return (
    <div role="status" className="vidro fixed top-[calc(env(safe-area-inset-top)+12px)] inset-x-4 md:left-auto md:w-96 rounded-m p-4 z-50 flex items-center gap-3">
      <p className="flex-1 text-sm">Nova versão disponível.</p>
      <button type="button" onClick={() => setPrecisaAtualizar(false)} className="min-h-toque px-3 text-sm text-texto-suave">Depois</button>
      <button type="button" onClick={() => updateServiceWorker(true)} className="min-h-toque px-4 rounded-full bg-destaque-forte text-white text-sm font-semibold">Atualizar</button>
    </div>
  )
}
