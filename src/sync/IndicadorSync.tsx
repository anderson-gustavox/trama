import { useEffect, useState, useSyncExternalStore } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../dados/db'
import { lerAtual } from './atual'
import { derivarEstado, inscreverInfo, lerInfo, type EstadoSync } from './estado'

function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  return online
}

export interface InfoEstadoSync {
  estado: EstadoSync
  /** Registros ainda não enviados. */
  pendentes: number
  /** Motivo do erro (quando estado = 'erro'). */
  erro: string | null
  /** ISO do último ciclo bem-sucedido. */
  ultimoSync: string | null
  /** Roda um ciclo agora ("Tentar de novo"). */
  sincronizarAgora: () => Promise<void>
}

/** Estado da sincronização para a interface. */
export function useEstadoSync(): InfoEstadoSync {
  const info = useSyncExternalStore(inscreverInfo, lerInfo, lerInfo)
  const pendentes = useLiveQuery(() => db.fila_sync.count(), [], 0)
  const online = useOnline()
  const estado = derivarEstado(info, pendentes, online)
  let erro = info.erro
  if (!erro && info.itensComErro > 0) {
    erro = `${info.itensComErro} ${info.itensComErro === 1 ? 'item não pôde' : 'itens não puderam'} ser enviados`
  }
  return {
    estado,
    pendentes,
    erro,
    ultimoSync: info.ultimoSync,
    sincronizarAgora: () => lerAtual()?.sincronizarAgora() ?? Promise.resolve(),
  }
}

const TEXTOS: Record<EstadoSync, string> = {
  local: 'Salvo no aparelho',
  sincronizando: 'Sincronizando…',
  sincronizado: 'Sincronizado',
  erro: 'Erro ao sincronizar',
}

const CORES: Record<EstadoSync, string> = {
  local: 'bg-amber-300',
  sincronizando: 'bg-sky-300 motion-safe:animate-pulse',
  sincronizado: 'bg-emerald-300',
  erro: 'bg-red-400',
}

function hora(iso: string) {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

/** Indicador compacto do estado da sincronização. Em erro, vira botão "Tentar de novo". */
export function IndicadorSync({ className = '' }: { className?: string }) {
  const { estado, pendentes, erro, ultimoSync, sincronizarAgora } = useEstadoSync()

  let detalhe = ''
  if (estado === 'sincronizado' && ultimoSync) detalhe = `às ${hora(ultimoSync)}`
  else if (estado === 'local' && pendentes > 0) detalhe = `${pendentes} ${pendentes === 1 ? 'alteração pendente' : 'alterações pendentes'}`

  const conteudo = (
    <>
      <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${CORES[estado]}`} />
      <span className="truncate">{TEXTOS[estado]}</span>
      {detalhe && <span className="sr-only">, {detalhe}</span>}
    </>
  )
  const base = `inline-flex items-center gap-2 text-sm text-texto-suave ${className}`

  return (
    <div role="status" aria-live="polite" title={detalhe || undefined}>
      {estado === 'erro' ? (
        <button
          type="button"
          onClick={() => void sincronizarAgora()}
          className={`${base} min-h-toque rounded-full px-3 hover:text-texto`}
          title={erro ?? undefined}
        >
          {conteudo}
          <span className="sr-only">. {erro}. Tocar para tentar de novo</span>
          <span aria-hidden className="underline">Tentar de novo</span>
        </button>
      ) : (
        <span className={base}>{conteudo}</span>
      )}
    </div>
  )
}
