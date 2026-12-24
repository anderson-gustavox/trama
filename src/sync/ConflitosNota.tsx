import { useId, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../dados/db'
import { descartarVersao, listarConflitos, restaurarVersao } from './conflitos'

function dataHora(iso: string) {
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/**
 * Aviso de versões guardadas por conflito de sincronização. Não renderiza nada
 * se a nota não tiver conflitos. Restaurar guarda a versão atual como nova cópia.
 */
export function ConflitosNota({ noteId }: { noteId: string }) {
  const conflitos = useLiveQuery(() => listarConflitos(db, noteId), [noteId], [])
  const [aberto, setAberto] = useState(false)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const idLista = useId()

  if (!conflitos.length) return null
  const n = conflitos.length

  const agir = async (id: string, acao: 'restaurar' | 'descartar') => {
    setOcupado(id)
    setErro(null)
    try {
      if (acao === 'restaurar') await restaurarVersao(db, id)
      else await descartarVersao(db, id)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível concluir a ação')
    } finally {
      setOcupado(null)
    }
  }

  return (
    <section className="vidro rounded-m p-4 flex flex-col gap-3" aria-label="Versões guardadas desta nota">
      <div className="flex flex-wrap items-center gap-3">
        <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-amber-300" />
        <p className="flex-1 min-w-48 text-texto">
          Esta nota foi editada em outro aparelho. Há {n} {n === 1 ? 'versão guardada' : 'versões guardadas'}.
        </p>
        <button
          type="button"
          onClick={() => setAberto((a) => !a)}
          aria-expanded={aberto}
          aria-controls={idLista}
          className="min-h-toque rounded-full px-4 font-semibold text-texto bg-white/10 hover:bg-white/15"
        >
          {aberto ? 'Ocultar' : 'Comparar'}
        </button>
      </div>

      {erro && <p role="alert" className="text-perigo text-sm">{erro}</p>}

      {aberto && (
        <ul id={idLista} className="flex flex-col gap-3">
          {conflitos.map((c) => (
            <li key={c.id} className="rounded-p border border-white/15 bg-black/30 p-4 flex flex-col gap-3">
              <p className="text-sm text-texto-suave">Guardada em {dataHora(c.detectado_em)}</p>
              {c.trecho && (
                <blockquote className="border-l-4 border-destaque pl-3 italic text-texto whitespace-pre-wrap">
                  {c.trecho}
                </blockquote>
              )}
              {c.comentario && <p className="text-texto whitespace-pre-wrap">{c.comentario}</p>}
              {!c.trecho && !c.comentario && <p className="text-texto-suave italic">(versão vazia)</p>}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={ocupado !== null}
                  onClick={() => void agir(c.id, 'restaurar')}
                  className="min-h-toque rounded-full px-4 font-semibold bg-destaque-forte text-white disabled:opacity-60"
                >
                  Restaurar esta versão
                </button>
                <button
                  type="button"
                  disabled={ocupado !== null}
                  onClick={() => void agir(c.id, 'descartar')}
                  className="min-h-toque rounded-full px-4 font-semibold text-texto bg-white/10 hover:bg-white/15 disabled:opacity-60"
                >
                  Descartar
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
