import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useSessao } from '../auth/sessao'
import { useSair } from '../app/useSair'
import { db } from '../dados/db'
import { IndicadorSync, useEstadoSync } from '../sync'
import { baixar, exportarJson, exportarMarkdown, nomeComData } from '../exportar/exportar'

function dataHora(iso: string) {
  return new Date(iso).toLocaleString('pt-BR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

const botao = 'min-h-toque px-5 rounded-full font-semibold flex items-center justify-center gap-2 disabled:opacity-60'

/** Rota /conta: conta, sincronização, exportação e sair. */
export function TelaConta() {
  const { sessao } = useSessao()
  const sair = useSair()
  const { estado, pendentes, erro, ultimoSync, sincronizarAgora } = useEstadoSync()
  const [ocupado, setOcupado] = useState<null | 'json' | 'md' | 'sync'>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [comFotos, setComFotos] = useState(false)

  const totais = useLiveQuery(async () => ({
    livros: await db.books.filter((l) => !l.deleted_at).count(),
    notas: await db.notes.filter((n) => !n.deleted_at).count(),
    fotos: await db.fotos.count(),
  }), [])

  const executar = async (tipo: 'json' | 'md') => {
    setOcupado(tipo)
    setAviso(null)
    try {
      if (tipo === 'json') {
        const dados = await exportarJson(db, { incluirFotos: comFotos })
        baixar(JSON.stringify(dados, null, 2), `${nomeComData('trama')}.json`, 'application/json')
        setAviso(`Exportação JSON gerada: ${dados.contagem.books} livros e ${dados.contagem.notes} notas.`)
      } else {
        baixar(await exportarMarkdown(db), `${nomeComData('trama-notas')}.zip`, 'application/zip')
        setAviso('Arquivo .zip gerado: um .md por livro, pronto para abrir no Obsidian.')
      }
    } catch (e) {
      console.error(e)
      setAviso('Não foi possível gerar a exportação. Tente de novo.')
    } finally {
      setOcupado(null)
    }
  }

  const sincronizar = async () => {
    setOcupado('sync')
    try { await sincronizarAgora() } finally { setOcupado(null) }
  }

  return (
    <div className="px-5 pt-[calc(env(safe-area-inset-top)+24px)] md:px-10 md:pt-10 max-w-2xl pb-10 flex flex-col gap-6">
      <h1 className="titulo-grande">Conta</h1>

      <section className="vidro rounded-g p-5 flex flex-col gap-1" aria-labelledby="conta-usuario">
        <h2 id="conta-usuario" className="text-sm font-medium text-texto-suave">Conectado como</h2>
        <p className="text-lg font-semibold break-all">{sessao?.user.email ?? '—'}</p>
        {totais && (
          <p className="text-texto-suave text-sm">
            {totais.livros} {totais.livros === 1 ? 'livro' : 'livros'} · {totais.notas} {totais.notas === 1 ? 'nota' : 'notas'}
            {totais.fotos > 0 && ` · ${totais.fotos} ${totais.fotos === 1 ? 'foto' : 'fotos'} no aparelho`}
          </p>
        )}
      </section>

      <section className="vidro rounded-g p-5 flex flex-col gap-3" aria-labelledby="conta-sync">
        <h2 id="conta-sync" className="text-lg font-semibold">Sincronização</h2>
        <IndicadorSync />
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-texto-suave">Alterações pendentes</dt>
          <dd>{pendentes}</dd>
          <dt className="text-texto-suave">Último envio</dt>
          <dd>{ultimoSync ? dataHora(ultimoSync) : 'ainda não sincronizou'}</dd>
          {estado === 'erro' && erro && (<><dt className="text-texto-suave">Erro</dt><dd className="text-perigo">{erro}</dd></>)}
        </dl>
        <button type="button" onClick={sincronizar} disabled={ocupado === 'sync'} className={`${botao} vidro self-start`}>
          {ocupado === 'sync' ? 'Sincronizando…' : 'Sincronizar agora'}
        </button>
      </section>

      <section className="vidro rounded-g p-5 flex flex-col gap-3" aria-labelledby="conta-exportar">
        <h2 id="conta-exportar" className="text-lg font-semibold">Exportar</h2>
        <p className="text-sm text-texto-suave">
          O JSON é um backup completo (inclui itens excluídos). O Markdown gera um arquivo por livro, com as notas
          por capítulo e as ligações como links do Obsidian.
        </p>
        <label className="flex items-center gap-3 min-h-toque cursor-pointer select-none">
          <input type="checkbox" checked={comFotos} onChange={(e) => setComFotos(e.target.checked)} className="size-5 accent-[var(--cor-destaque)]" />
          <span>Incluir as fotos no JSON <span className="text-sm text-texto-suave">(arquivo maior)</span></span>
        </label>
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => executar('json')} disabled={!!ocupado} className={`${botao} bg-white text-black`}>
            {ocupado === 'json' ? 'Gerando…' : 'Exportar tudo (JSON)'}
          </button>
          <button type="button" onClick={() => executar('md')} disabled={!!ocupado} className={`${botao} bg-destaque-forte text-white`}>
            {ocupado === 'md' ? 'Gerando…' : 'Exportar notas (Markdown)'}
          </button>
        </div>
        {aviso && <p role="status" className="text-sm">{aviso}</p>}
      </section>

      <button type="button" onClick={() => void sair()} className={`${botao} self-start border border-perigo/60 text-perigo`}>
        Sair
      </button>
    </div>
  )
}
