import { useLiveQuery } from 'dexie-react-hooks'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { db } from '../dados/db'

type Passo = 'inicio' | 'progresso' | 'nota'

/** Folha inferior: adicionar livro, registrar progresso ou criar nota. */
export function MenuAdicionar({ aberto, aoFechar }: { aberto: boolean; aoFechar: () => void }) {
  const [passo, setPasso] = useState<Passo>('inicio')
  const navegar = useNavigate()
  const painel = useRef<HTMLDivElement>(null)
  const livros = useLiveQuery(
    () => db.books.filter((l) => !l.deleted_at && l.status !== 'lido').toArray()
      .then((ls) => ls.sort((a, b) => (a.status === 'lendo' ? -1 : 1) - (b.status === 'lendo' ? -1 : 1) || b.updated_at.localeCompare(a.updated_at))),
    [],
  )

  useEffect(() => {
    if (!aberto) { setPasso('inicio'); return }
    painel.current?.focus()
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && aoFechar()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [aberto, aoFechar])

  const ir = (url: string) => { aoFechar(); navegar(url) }
  const opcao = 'w-full min-h-14 rounded-m px-4 flex items-center gap-3 text-left hover:bg-white/10 active:bg-white/15 font-medium'

  return (
    <AnimatePresence>
      {aberto && (
        <div className="fixed inset-0 z-[60]">
          <motion.button type="button" aria-label="Fechar" onClick={aoFechar} className="absolute inset-0 bg-black/60"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          <motion.div ref={painel} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Adicionar"
            className="vidro absolute inset-x-3 bottom-[calc(12px+env(safe-area-inset-bottom))] md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:w-[420px] md:bottom-auto md:top-24 rounded-g p-3 max-h-[75dvh] overflow-y-auto outline-none"
            initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 36 }}>
            {passo === 'inicio' ? (
              <ul>
                <li><button type="button" className={opcao} onClick={() => ir('/adicionar/livro')}><span aria-hidden className="text-2xl">📚</span> Livro</button></li>
                <li><button type="button" className={opcao} onClick={() => setPasso('progresso')}><span aria-hidden className="text-2xl">📈</span> Progresso de leitura</button></li>
                <li><button type="button" className={opcao} onClick={() => setPasso('nota')}><span aria-hidden className="text-2xl">✍️</span> Nota ou destaque</button></li>
              </ul>
            ) : (
              <>
                <div className="flex items-center gap-1 mb-1">
                  <button type="button" aria-label="Voltar" onClick={() => setPasso('inicio')} className="min-h-toque min-w-toque rounded-full hover:bg-white/10">‹</button>
                  <p className="font-semibold">{passo === 'progresso' ? 'Registrar progresso em…' : 'Nota em qual livro?'}</p>
                </div>
                {livros?.length === 0 && (
                  <p className="p-4 text-texto-suave">Nenhum livro em leitura. <button type="button" className="underline" onClick={() => ir('/adicionar/livro')}>Adicionar livro</button></p>
                )}
                <ul>
                  {livros?.map((l) => (
                    <li key={l.id}>
                      {passo === 'progresso' ? (
                        <button type="button" className={opcao} onClick={() => ir(`/livro/${l.id}#progresso`)}>
                          <Miniatura url={l.capa_url} /> <span className="truncate">{l.titulo}</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-1">
                          <span className="flex-1 min-w-0 flex items-center gap-3 px-4 py-2"><Miniatura url={l.capa_url} /><span className="truncate font-medium">{l.titulo}</span></span>
                          <button type="button" aria-label={`Nota por foto em ${l.titulo}`} className="min-h-toque min-w-toque rounded-full hover:bg-white/10 text-xl" onClick={() => ir(`/livro/${l.id}/nota/nova?modo=foto`)}>📷</button>
                          <button type="button" aria-label={`Escrever nota em ${l.titulo}`} className="min-h-toque min-w-toque rounded-full hover:bg-white/10 text-xl" onClick={() => ir(`/livro/${l.id}/nota/nova?modo=texto`)}>✏️</button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}

function Miniatura({ url }: { url: string | null }) {
  return (
    <span className="w-8 aspect-[2/3] shrink-0 rounded-[4px] overflow-hidden bg-white/10 inline-block">
      {url && <img src={url} alt="" referrerPolicy="no-referrer" className="size-full object-cover" />}
    </span>
  )
}
